// ============================================================
//  AYAB Web Serial Interface (API v6)
//  this is some ugly shit. ai generated mess with some 2-3 hours of debugging on top of it.
//  but it works. for now.
// ============================================================

class SLIPDecoder {
  constructor() {
    this.buffer = [];
    this.escape = false;
  }

  decode(chunk) {
    const messages = [];
    for (let byte of chunk) {
      if (byte === 0xC0) {
        if (this.buffer.length > 0) {
          messages.push(new Uint8Array(this.buffer));
          this.buffer = [];
        }
        this.escape = false;
      } else if (byte === 0xDB) {
        this.escape = true;
      } else if (this.escape) {
        this.escape = false;
        if (byte === 0xDC) this.buffer.push(0xC0);
        else if (byte === 0xDD) this.buffer.push(0xDB);
        else this.buffer.push(byte); // invalid escape, treat as raw
      } else {
        this.buffer.push(byte);
      }
    }
    return messages;
  }
}

function slipEncode(data) {
  const out = [0xC0];
  for (let byte of data) {
    if (byte === 0xC0) out.push(0xDB, 0xDC);
    else if (byte === 0xDB) out.push(0xDB, 0xDD);
    else out.push(byte);
  }
  out.push(0xC0);
  return new Uint8Array(out);
}

function crc8(data) {
  let crc = 0;
  for (let byte of data) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) {
      if (crc & 0x01) crc = (crc >> 1) ^ 0x8C;
      else crc >>= 1;
    }
  }
  return crc;
}

class AYABInterface {
  constructor() {
    this.port = null;
    this.reader = null;
    this.writer = null;
    this.decoder = new SLIPDecoder();

    // State
    this.currentLineNumber = null;
    this.readyForNextRow = false;
    this.machineReady = false;       // set by indState
    this.knittingStarted = false;    // set by cnfStart
    this.lastError = null;

    // Callbacks
    this.onLineRequest = null;       // (lineNumber) => {}
    this.onStateIndication = null;   // (ready, carriagePos, direction) => {}

    // Internal promise resolver for waitForLineRequest()
    this._lineRequestResolve = null;
    this._waiters = [];   // [{ id, resolve, reject, timer }]
  }

  // ----------------------------------------------------------
  //  Public API
  // ----------------------------------------------------------

  async connect() {
    if (!navigator.serial) {
      throw new Error('Web Serial API not supported. Use Chrome/Edge over HTTPS or localhost.');
    }

    this.port = await navigator.serial.requestPort();
    await this.port.open({ baudRate: 115200, dataBits: 8, stopBits: 1, parity: 'none', flowControl: 'none' });

    await new Promise(resolve => setTimeout(resolve, 2000)); // Wait for bootloader + firmware init

    this.writer = this.port.writable.getWriter();
    this._readLoop(); // start background reader
    console.log('AYAB serial port opened at 115200 baud');
  }

  async disconnect() {
    if (this.reader) {
      await this.reader.cancel();
      this.reader = null;
    }
    if (this.writer) {
      this.writer.releaseLock();
      this.writer = null;
    }
    if (this.port) {
      await this.port.close();
      this.port = null;
    }
  }

  /**
   * Perform the initial handshake (reqInfo → cnfInfo, reqInit → cnfInit).
   * @param {number} machineType - 0: KH-910/950, 1: KH-930/940/965, 2: KH-270
   */
  async initialize(machineType = 0) {
    const infoP = this._waitForMessage(0xC3);
    await this._sendMessage([0x03]);
    await infoP;
    console.log('cnfInfo received');

    const req = [0x05, machineType];
    req.push(crc8(req));
    console.log('reqInit bytes:', req);

    const initP = this._waitForMessage(0xC5);
    await this._sendMessage(req);
    const reply = await initP;
    if (reply[1] !== 0) {
        throw new Error(`cnfInit failed with error code ${reply[1]}`);
    }
    console.log('cnfInit success');
  }
  
  waitForMachineReady(timeoutMs = 60000) {
  if (this.machineReady) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error('Timeout waiting for indState ready')),
      timeoutMs
    );
    const prev = this.onStateIndication;
    this.onStateIndication = (ready, pos, dir) => {
      if (prev) prev(ready, pos, dir);
      if (ready) {
        clearTimeout(timer);
        this.onStateIndication = prev;
        resolve();
      }
    };
  });
}

  /**
   * Start a knitting operation.
   * @param {number} startNeedle - 0–198
   * @param {number} stopNeedle  - 0–199
   * @param {number} flags       - bit0: continuous reporting, bit1: beep
   */
  async startKnitting(startNeedle = 0, stopNeedle = 199, flags = 0) {
    if (!this.machineReady) {
      throw new Error('Machine not ready. Wait for indState with ready=0.');
    }
    const msg = [0x01, startNeedle, stopNeedle, flags];
    msg.push(crc8(msg));
    await this._sendMessage(msg);
    this.readyForNextRow = false;
    await this._waitForMessage(0xC1); // cnfStart
    this.knittingStarted = true;
    console.log('Knitting started');
  }

  /**
   * Wait until the machine requests the next line (reqLine).
   * Returns a Promise that resolves with the requested line number.
   * This is the core "has the row been knit?" signal.
   */
  waitForLineRequest() {
    if (this.readyForNextRow && this.currentLineNumber !== null) {
      return Promise.resolve(this.currentLineNumber);
    }
    return new Promise((resolve) => {
      this._lineRequestResolve = resolve;
    });
  }

  /**
   * Submit one row of knitting data.
   * Must be called after waitForLineRequest() resolves (or when readyForNextRow is true).
   *
   * @param {Uint8Array|number[]} pixelData - 15 or 25 bytes (each bit = one needle, 1 = knit)
   * @param {boolean} isLastLine - set true for the final row
   * @param {number}  color      - color changer information (0 for single-color)
   */
  async submitRow(pixelData, isLastLine = false, color = 0) {
    if (!this.readyForNextRow) {
      throw new Error('Machine has not requested a line yet. Await waitForLineRequest() first.');
    }
    if (this.currentLineNumber === null) {
      throw new Error('No line number received from machine.');
    }

    const lineNum = this.currentLineNumber;
    const flags = isLastLine ? 0x01 : 0x00;

    // Build cnfLine: id, line, flags, color, pixelData[], crc8
    const msg = [0x42, lineNum, flags, color, ...pixelData];
    msg.push(crc8(msg));

    await this._sendMessage(msg);

    // We are no longer ready until the next reqLine arrives
    this.readyForNextRow = false;
    this.currentLineNumber = null;
  }

  // ----------------------------------------------------------
  //  Internal serial I/O
  // ----------------------------------------------------------

  async _sendMessage(bytes) {
    const encoded = slipEncode(new Uint8Array(bytes));
    await this.writer.write(encoded);
  }

  async _readLoop() {
    this.reader = this.port.readable.getReader();
    try {
      while (true) {
        const { value, done } = await this.reader.read();
        if (done) break;
        if (value) {
          const messages = this.decoder.decode(value);
          console.log(messages)
          for (let msg of messages) {
            this._handleMessage(msg);
          }
        }
      }
    } catch (err) {
      console.error('Serial read error:', err);
    } finally {
      this.reader.releaseLock();
    }
  }

  _handleMessage(msg) {
    if (msg.length === 0) return;
    const id = msg[0];

    // Resolve any pending waiters for this ID first.
    for (const w of this._waiters.slice()) {
        if (w.id === id) {
        clearTimeout(w.timer);
        this._waiters = this._waiters.filter(x => x !== w);
        w.resolve(msg);
        }
    }

    // Always dispatch to the normal handler too.
    switch (id) {
        case 0x82: { // reqLine
            const lineNumber = msg[1];
            this.currentLineNumber = lineNumber;
            this.readyForNextRow = true;

            if (this._lineRequestResolve) {
                const resolve = this._lineRequestResolve;
                this._lineRequestResolve = null;
                resolve(lineNumber);
            }
            if (this.onLineRequest) this.onLineRequest(lineNumber);
            break;
        }

        case 0x84: { // indState
            const ready = msg[1] === 0;
            this.machineReady = ready;
            if (this.onStateIndication) {
                // carriage position (msg[8]?) and direction (msg[9]) per spec
                this.onStateIndication(ready, msg[8], msg[9]);
            }
            break;
        }

        case 0xC1: { // cnfStart
            const success = msg[1] === 0;
            if (!success) {
                this.lastError = `cnfStart error code: ${msg[1]}`;
                console.error(this.lastError);
            }
            break;
        }

        case 0xC3: {
            console.log('cnfInfo:', msg);
            break;
        }

        case 0xC5: {
            const success = msg[1] === 0;
            if (!success) {
            this.lastError = `cnfInit error code: ${msg[1]}`;
            console.error(this.lastError);
            } else {
            console.log('Machine initialized successfully');
            }
            break;
        }
        default:
            console.log('Unhandled message id:', id.toString(16), msg);
    }
  }


  _waitForMessage(expectedId, timeoutMs = 5000) {
    return new Promise((resolve, reject) => {
        const waiter = { id: expectedId, resolve, reject, timer: null };
        waiter.timer = setTimeout(() => {
        this._waiters = this._waiters.filter(w => w !== waiter);
        reject(new Error(`Timeout waiting for message 0x${expectedId.toString(16)}`));
        }, timeoutMs);
        this._waiters.push(waiter);
    });
  }
}