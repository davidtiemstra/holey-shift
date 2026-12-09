// need to implement line by line knitting coming in actual game code
// look at candybox 2 code. maybe.

// need to implement

const NEEDLEBED = 200
const STARTNEEDLE = 59
const STOPNEEDLE = 139

const ACT_NDL = "|"
const INA_NDL = "o"

const ayab = new AYABInterface();

async function initializeMachine() {
    // 1. Connect to serial port
    await ayab.connect();

    // 2. Handshake, argument corrresponds to machine type
    await ayab.initialize(0);

    // 3. Wait until the carriage passes the left hall sensor (indState ready)
    ayab.onStateIndication = (ready) => {
        if (ready) console.log('Machine is ready — you can start knitting.');
    };
    // Alternatively poll `ayab.machineReady` in your render loop.

    console.log("Waiting for machine ready...")
    await ayab.waitForMachineReady();  // wait for carriage at home position
    
    console.log("machine ready!")

    await ayab.startKnitting(STARTNEEDLE, STOPNEEDLE); // startNeedle, stopNeedle
}

async function knitRow(row, isLast = false) {
    // ALWAYS send 25 byte message (ie 200 needles)
    row = row.padStart(STOPNEEDLE - STARTNEEDLE, INA_NDL).padStart(STOPNEEDLE + 1, INA_NDL).padEnd(NEEDLEBED, INA_NDL)
    as_numbers = row.split("").map((x) => 0 + (x == ACT_NDL))
    pixelData = []
    for(let i=0; i<200; i+=8){
        byte = 0
        for(let n=0; n<8;n++){
            byte += as_numbers[i + n] * Math.pow(2, 7-n)
        }
        pixelData.push(byte)
    }

    console.log(pixelData)
    
    console.log("waiting for line request.")
    await ayab.waitForLineRequest(); // resolves when the previous row is done

    console.log("sending row: ", row)
    await ayab.submitRow(pixelData, isLast);
}

function switchNeedle(i){
    let needle = document.getElementById(`n${i}`)
    needle.innerHTML = (needle.innerHTML == INA_NDL) ? ACT_NDL : INA_NDL
}

function knitCurrentRow(){
    knitRow(currentRow.innerText)
}

// start by populating the rows:
console.log("ok lets go")
let currentRow = document.getElementById("knitting");
let currentRowHTML = ""
for(let i=0; i < STOPNEEDLE - STARTNEEDLE; i++){
    currentRowHTML += `<span id="n${i}" onclick="switchNeedle(${i})">${INA_NDL}</span>`
}
currentRow.innerHTML = currentRowHTML