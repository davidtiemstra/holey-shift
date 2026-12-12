// By David Tiemstra. Creative Commons license whatever.

// good progress. still need to add:
// [ ] sounds (important)
// [ ] levels (important. can do some randomly if i have to)
// [ ] debugging wit da machine


// get overwritten immediately
let leftNeedle = 20;
let rightNeedle = 20;

let selectedNeedleInput = null;
let needleInputs = {
    "left": leftNeedle.toString(),
    "right": rightNeedle.toString()
}

const NO_MACHINE_MODE = true;

const NEEDLEBED = 200
let startNeedle = 99 - leftNeedle
let stopNeedle = 99 + rightNeedle

// some nice symbols that are actually in centschbkmono:
// ﬁ ◊ ∞ ∙ ∕ ∑ ∏ ∆ ∂ ™ ₣ › ‹ ‰ … • ‡ † Ω ˚ ˇ ˘ ˆƒ ı đ d ë e ö o » « § * – · ~
// ■ ◙ ♦ ♪ ☼ ✶ ҂ ● ◦ Փ Օ ֍ ֎ (consolas)
const NEEDLE_STATES = {
    e:  "•",  // empty needle
    s:  "†", // single
    d:  "‡", // double
}

const PLAYHEAD = {
    "-1": "«",
    "1": "»"
}

const ARROWS = {
    left: "",
    right: ""
}

let INA_NDL = "0"
let ACT_NDL = "1"

// these are the puzzles. move to a json or smth.
// each row needs an instruction set for how to reach it.
let PUZZLE_ROWS;

let rowState;
let rowIndex = 0;
let LEVEL_COUNT; // technically not a const but its important enough that im keeping it allcaps.
let firstActiveNeedle = 0;
let lastActiveNeedle;
let activeNeedleCount;


let player = {
    pos: 0, // first needle
    dir: 1 // facing right
}

let ctx, osc;

const ayab = new AYABInterface();

const gameButtons = {
    left: document.getElementById("leftButton"),
    right: document.getElementById("rightButton"),
    carryStitch:  document.getElementById("carryStitchButton"),
    knitRows: document.getElementById("knitRowsButton")
}

const currentRow = document.getElementById("currentRow");
const playheadRow = document.getElementById("playheadRow");
const oldRows = document.getElementById("oldRows");

let uiText = document.getElementById("uiText");

let waitingForMachine = true;
let laceCarriageLeft = true;
let machineString = ""

function initGame(json){
    PUZZLE_ROWS = json;
    LEVEL_COUNT = PUZZLE_ROWS[rowIndex].state.length; // technically not a const but its important enough that im keeping it allcaps.
    firstActiveNeedle = 0;
    lastActiveNeedle = LEVEL_COUNT - 1;
    activeNeedleCount = LEVEL_COUNT;

    initializeAudio();

    // fill with placeholder levels to reach single stitch
    if(PUZZLE_ROWS.length < LEVEL_COUNT){
        for(let i = PUZZLE_ROWS.length; i < LEVEL_COUNT; i++){
            PUZZLE_ROWS.push(
            {
                state: Array(LEVEL_COUNT - i).fill("s"),
                playerPos: 0,
                initSteps: [] // no steps needed
            });
        }
    }
    
    // load row
    loadRow(rowIndex);

    console.log(rowState)
    
    // set left and right needle for machine initialization
    leftNeedle = Math.ceil(rowState.length / 2);
    rightNeedle = rowState.length - leftNeedle;
    startNeedle = 99 - leftNeedle;
    stopNeedle = 99 + rightNeedle;
    needleInputs = {
        "left": leftNeedle.toString(),
        "right": rightNeedle.toString()
    }
    
    setNeedleFields();

    //show symbols in legend
    for(let [key, needle] of Object.entries(NEEDLE_STATES)){
        document.getElementById(`${key}Symbol`).innerHTML = needle;
    }
    
    resetMachineString();
}

function initializeAudio(){
    ctx = new (window.AudioContext || window.webkitAudioContext)();
 
    // wavetable?? whatever
    const wave = new PeriodicWave(ctx, {
        real: wavetable.real,
        imag: wavetable.imag,
    });

    playSweep(wave, 1, 0.1, 0.5)

    // const filter = ctx.createBiquadFilter();
    // // 'lowpass' | 'highpass' | 'bandpass' | 'lowshelf' | 'highshelf' | 'peaking' | 'notch' | 'allpass'
    // filter.type = "highpass";
    // filter.frequency.value = 1000;
    // filter.Q.value = 1; 

    
    // // Delay
    // const delay = ctx.createDelay(5.0); // max delay in seconds
    // delay.delayTime.value = 0.3;

    // // Oscillator
    // osc = ctx.createOscillator(); // instantiate an oscillator
    // osc.type = 'sine'; // this is the default - also square, sawtooth, triangle
    // osc.frequency.value = 1440; // Hz
    // osc.connect(ctx.destination); // connect it to the destination
    // osc.start(); // start the oscillator
    // osc.stop(ctx.currentTime + 0.2); // stop 2 seconds after the current time

}

const sweepLength = 2;
function playSweep(wave, time, attackTime, releaseTime) {
  const osc = new OscillatorNode(ctx, {
    frequency: 380,
    type: "custom",
    periodicWave: wave,
  });

  const sweepEnv = new GainNode(ctx);
  sweepEnv.gain.cancelScheduledValues(time);
  sweepEnv.gain.setValueAtTime(0, time);
  sweepEnv.gain.linearRampToValueAtTime(1, time + attackTime);
  sweepEnv.gain.linearRampToValueAtTime(0, time + sweepLength - releaseTime);

  osc.connect(sweepEnv).connect(ctx.destination);
  osc.start(time);
  osc.stop(time + sweepLength);
}

async function initializeMachine() {
    if(ayab.machineReady) return;

    if(NO_MACHINE_MODE){
        document.getElementById("machineConnected").innerHTML = "Yes"
        document.getElementById("machineReady").innerHTML = "Yes";
        document.getElementById("initializeMachineButton").className = "button buttonInactive";
        document.getElementById("updateNeedleCountButton").className = "button buttonInactive";
        toggleWaitingForMachine(false)
        updateHTML();
        return;
    }

    // 1. Connect to serial port
    await ayab.connect();

    // 2. Handshake, argument corrresponds to machine type
    await ayab.initialize(0);

    // 3. Wait until the carriage passes the left hall sensor (indState ready)
    ayab.onStateIndication = (ready) => {
        if (ready) console.log('Machine is ready — you can start knitting.');
    };
    // Alternatively poll `ayab.machineReady` in your render loop.

    document.getElementById("machineConnected").innerHTML = "Yes"
    console.log("Waiting for machine ready...")

    uiText.innerHTML = "move lace carriage to starting position..."

    await ayab.waitForMachineReady();  // wait for carriage at home position
    
    document.getElementById("machineReady").innerHTML = "Yes";
    document.getElementById("initializeMachineButton").className = "button buttonInactive";
    toggleWaitingForMachine(false)
    updateHTML();
    console.log("machine ready!")

    await ayab.startKnitting(startNeedle - 1, stopNeedle + 1); // startNeedle, stopNeedle

    defaultUiText();
}

function switchNeedle(i){
    if(waitingForMachine) return;
    let needle = document.getElementById(`n${i}`);
    needle.innerHTML = (needle.innerHTML == INA_NDL) ? ACT_NDL : INA_NDL;
}

async function sendRow(row, isLast = false) {
    // this should only do machine communication stuff.

    console.log("sending machine string: ", machineString)
    // >>>> INSERT OPERATOR SOUND COMMAND
    if(NO_MACHINE_MODE) {
        resetMachineString();
        return;
    }

    toggleWaitingForMachine(true);
    // ALWAYS send 25 byte message (ie 200 needles)
    row = row.padStart(stopNeedle - startNeedle, INA_NDL).padStart(stopNeedle + 1, INA_NDL).padEnd(NEEDLEBED, INA_NDL)
    as_numbers = row.split("").map((x) => 0 + (x == ACT_NDL))
    pixelData = []
    for(let i=0; i<200; i+=8){
        byte = 0
        for(let n=0; n<8;n++){
            byte += as_numbers[i + n] * Math.pow(2, n)
        }
        pixelData.push(byte)
    }

    console.log(pixelData)
    
    console.log("waiting for line request.")
    await ayab.waitForLineRequest(); // resolves when the previous row is done

    console.log("sending row: ", row);
    await ayab.submitRow(pixelData, isLast);
    
    await ayab.waitForLineRequest(); // resolves when the previous row is done
    
    laceCarriageLeft = !laceCarriageLeft;
    
    resetMachineString();

    toggleWaitingForMachine(false);
}

function knitRows(){
    if( waitingForMachine ) return;
    
    lockInStitches();
    updateHTML();

    // lace carriage always has to be on the left at the end.
    // not proud of this but im in a hurry.
    if(!laceCarriageLeft && rowState.filter(n => n.length>1).length > 0){
        sendRow(machineString);
        sendRow(machineString);
        sendRow(machineString);
    } else if(!laceCarriageLeft){
        sendRow(machineString);
    } else {
        sendRow(machineString);
        sendRow(machineString);
    }

    toggleWaitingForMachine(true);

    console.log("knit twice with regular carriage. should play a little beep.")
    // >>>>> INSERT PLAY SOUND FOR OPERATOR HERE
    setTimeout(() => {
        toggleWaitingForMachine(false);
        progressLevel();
    }, NO_MACHINE_MODE ? 1000 : 4000);
}

function progressLevel(){
    // first find out what level to progress to:
    rowIndex = LEVEL_COUNT - activeNeedleCount;

    oldRows.innerHTML = currentRow.innerText + "<br>" + oldRows.innerHTML;

    loadRow(rowIndex);
}

function resetMachineString(){
    machineString = "".padStart(LEVEL_COUNT, "0");
}

function loadRow(row){
    // load level state.  adjust empty needle padding at the edges to match previous row position.
    console.log(LEVEL_COUNT, PUZZLE_ROWS[row].state.length , firstActiveNeedle)
    rowState = Array(firstActiveNeedle).fill("e")
        .concat(PUZZLE_ROWS[row].state)
        .concat(Array(LEVEL_COUNT - PUZZLE_ROWS[row].state.length - firstActiveNeedle).fill("e"));

    player.pos = PUZZLE_ROWS[row].playerPos + firstActiveNeedle;
    player.dir = -1

    // run knitting code to sync machine:
    if(!NO_MACHINE_MODE){
        for(let step of PUZZLE_ROWS[row].initSteps){
            sendRow(step.padStart(firstActiveNeedle + step.length, INA_NDL).padEnd(LEVEL_COUNT, INA_NDL));
        }
    }

    updateHTML();
    defaultUiText();
}

function updateHTML(){
    let currentRowHTML = "";
    for(let i=0; i < rowState.length; i++){
        currentRowHTML += `<span class="needle${rowState[i].length==1 ? "Locked" : "Loose"}" id="n${i}">${NEEDLE_STATES[rowState[i][0]]}</span>`
    }
    currentRow.innerHTML = currentRowHTML

    playheadRow.innerHTML = PLAYHEAD[player.dir.toString()].padStart(player.pos + 1, " ").padEnd(rowState.length, " ");

    // also edit movement etc button class.
    if(waitingForMachine) return;

    gameButtons.left.className = `button ${playerCanMove(-1) ? "buttonActive" : "buttonInactive"}`;
    gameButtons.right.className = `button ${playerCanMove(1) ? "buttonActive" : "buttonInactive"}`;
    gameButtons.carryStitch.className = `button ${canCarryStitch() ? "buttonActive" : "buttonInactive"}`;
    if(!playerCanMove(-1) && !playerCanMove(1) && !canCarryStitch()){
        uiText.innerHTML = "no valid moves left. end turn."
    } else{
        defaultUiText();
    }
}

function defaultUiText(){
    if(!waitingForMachine){
        uiText.innerHTML = `reduce row width to 1. current row width: ${activeNeedleCount}`;
    }
}
    

function toggleWaitingForMachine(waiting){
    waitingForMachine = waiting
    for(let b of Object.values(gameButtons)){
        b.className = `button ${waiting ? "buttonInactive" : "buttonActive"}`;
    }
    currentRow.style.color = waiting ? "grey" : "white"
    uiText.innerHTML = "waiting for machine..."
}

function selectNeedleInput(needle){
    selectedNeedleInput = needle;
}

function updateNeedleCount(){
    if(ayab.machineReady) return;

    leftNeedleInt = parseInt(needleInputs["left"] );
    rightNeedleInt = parseInt(needleInputs["right"] )
    if (leftNeedleInt && leftNeedleInt > 0 && leftNeedleInt <= 100 && rightNeedleInt && rightNeedleInt > 0 && rightNeedleInt <= 100 ){
        leftNeedle = leftNeedleInt;
        rightNeedle = rightNeedleInt;
        startNeedle = 99 - leftNeedle;
        stopNeedle = 99 + rightNeedle;
        clearCurrentRow();
        selectedNeedleInput = null;
    }
}

function setNeedleFields(){
    for (let needle in needleInputs){
        needleInputs[needle] = needleInputs[needle].padEnd(6, " ");
        document.getElementById(`${needle}NeedleInput`).innerHTML = needleInputs[needle]
    }
}

function playerCanMove(dir){
    const tryPos = (player.pos - firstActiveNeedle + dir + activeNeedleCount) % activeNeedleCount + firstActiveNeedle;
    return !["e", "el"].includes(rowState[tryPos])
}

function movePlayer(dir){
    if(waitingForMachine) return;

    // first collision check. this loops around the edges
    const tryPos = (player.pos - firstActiveNeedle + dir + activeNeedleCount) % activeNeedleCount + firstActiveNeedle;
    if(["e", "el"].includes(rowState[tryPos])) return;

    // are we turning?
    if(dir != player.dir){
        // send row to lace carriage
        sendRow(machineString);
        lockInStitches();
        
        player.dir = dir;
    }

    // then move
    player.pos = tryPos;

    updateHTML();
}

function lockInStitches(){
    // lock in loose stitches
    rowState = rowState.map(n => {switch(n){
        case "e":
        case "el":
            return "e";
        case "s":
        case "sl":
            return "s";
        case "d":
        case "dl":
            return "d";
    }});
}

function canCarryStitch(){
    if(waitingForMachine) return false;

    // only carry single stitches
    if(rowState[player.pos] != "s") return false;
    console.log()

    const tryPos = player.pos + player.dir;

    if(tryPos < 0 || tryPos > LEVEL_COUNT) return false;
    
    // only move to locked in single and empty needles
    switch(rowState[tryPos]){
        case "s":
            return true;
        case "e":
            return true;
        default:
            return false;
    }
}

function carryStitch(){
    if(!canCarryStitch()) return;

    const tryPos = player.pos + player.dir;
    
    // only move to locked in single and empty needles
    switch(rowState[tryPos]){
        case "s":
            rowState[tryPos] = "dl";
            break;
        case "e":
            rowState[tryPos] = "sl";
            break;
        default:
            return;
    }
    rowState[player.pos] = "el";
    
    // update machine bitstring
    machineString = machineString.slice(0,player.pos) + "1" + machineString.slice(player.pos + 1)
    console.log(machineString)

    player.pos = tryPos;
    
    // update first and last active needles
    firstActiveNeedle = rowState.findIndex(n => n != "e" && n != "el");
    lastActiveNeedle = rowState.findLastIndex(n => n != "e" && n != "el");
    activeNeedleCount = lastActiveNeedle - firstActiveNeedle + 1;


    updateHTML();
    defaultUiText();
}

document.addEventListener("keydown", (event) => {

  if (event.code == "ArrowLeft"){
    movePlayer(-1);
  }
  if (event.code == "ArrowRight"){
    movePlayer(1);
  }
  if (["z","Z"].includes(event.key)){
    // carry stitch forward
    carryStitch();
  }
  if (["x","X"].includes(event.key)){
    // bring in the next row
    knitRows();
  }

  if (selectedNeedleInput && (parseInt(event.key) > 0 || event.key === "0")) {
    needleInputs[selectedNeedleInput] = needleInputs[selectedNeedleInput].replace(/ /g, "") + event.key;
    setNeedleFields();
  }

  if (selectedNeedleInput && event.code == "Backspace") {
    let ni = needleInputs[selectedNeedleInput];
    ni = ni.replace(/ /g, "");
    needleInputs[selectedNeedleInput] = ni.substring(0, ni.length - 1);
    setNeedleFields();
  }
});


// initialize game upon loading levels json.
fetch("rows.json")
    .then(response => response.json())
    .then(json => initGame(json));