// need to implement line by line knitting coming in actual game code
// look at candybox 2 code. maybe.

// need to implement

let leftNeedle = 30;
let rightNeedle = 30;

let selectedNeedleInput = null;
let needleInputs = {
    "left": "30",
    "right": "30"
}

const NO_MACHINE_MODE = true;

const NEEDLEBED = 200
let startNeedle = 99 - leftNeedle
let stopNeedle = 99 + rightNeedle

const ACT_NDL = "|"
const INA_NDL = "o"

const ayab = new AYABInterface();
const sendCurrentRowButton = document.getElementById("sendCurrentRowButton")
const knitRowsButton = document.getElementById("knitRowsButton")
const currentRow = document.getElementById("currentRow");

let waitingForMachine = true;
let laceCarriageLeft = true;

async function initializeMachine() {
    if(ayab.machineReady) return;

    if(NO_MACHINE_MODE){
        document.getElementById("machineConnected").innerHTML = "Yes"
        document.getElementById("machineReady").innerHTML = "Yes";
        document.getElementById("initializeMachineButton").className = "button buttonInactive";
        toggleWaitingForMachine(false)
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

    await ayab.waitForMachineReady();  // wait for carriage at home position
    
    document.getElementById("machineReady").innerHTML = "Yes";
    document.getElementById("initializeMachineButton").className = "button buttonInactive";
    toggleWaitingForMachine(false)
    console.log("machine ready!")

    await ayab.startKnitting(startNeedle - 1, stopNeedle + 1); // startNeedle, stopNeedle
}

async function sendRow(row, isLast = false) {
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
}

function switchNeedle(i){
    if(waitingForMachine) return;
    let needle = document.getElementById(`n${i}`);
    needle.innerHTML = (needle.innerHTML == INA_NDL) ? ACT_NDL : INA_NDL;
}

async function sendCurrentRow(){
    if(waitingForMachine) return;

    toggleWaitingForMachine(true);

    if(!NO_MACHINE_MODE){
        await sendRow(currentRow.innerText);
    }

    let oldRows = document.getElementById("oldRows");
    oldRows.innerHTML = currentRow.innerText + "<br>" + oldRows.innerHTML;
    clearCurrentRow();
    laceCarriageLeft = !laceCarriageLeft;
    toggleWaitingForMachine(false);

}

function knitRows(){
    if(!laceCarriageLeft || waitingForMachine) return;
    console.log("knit twice with regular carriage. should play a little beep.")
}

function clearCurrentRow(){
    let currentRowHTML = ""
    for(let i=0; i < stopNeedle - startNeedle; i++){
        currentRowHTML += `<span class="needle" id="n${i}" onclick="switchNeedle(${i})">${INA_NDL}</span>`
    }
    currentRow.innerHTML = currentRowHTML
}

function toggleWaitingForMachine(waiting){
    waitingForMachine = waiting
    sendCurrentRowButton.className = `button ${waiting ? "buttonInactive" : "buttonActive"}`;
    knitRowsButton.className = `button ${ (waiting || !laceCarriageLeft) ? "buttonInactive" : "buttonActive"}`;
    currentRow.style.color = waiting ? "grey" : "white"
    currentRow.style.cursor = waiting ? "default" : "pointer"
}

function selectNeedleInput(needle){
    selectedNeedleInput = needle;
}

function resetNeedlecount(){
    // NOTE: WONT WORK PROBABLY BC I DONT DO THE "START KNITTING" AGAIN. PROBLEM?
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

document.addEventListener("keydown", (event) => {
  if (selectedNeedleInput && (parseInt(event.key) > 0 || event.key === "0")) {
    needleInputs[selectedNeedleInput] = needleInputs[selectedNeedleInput].replace(/ /g, "") + event.key;
    setNeedleFields();
  }
  if (selectedNeedleInput && event.code == "Backspace") {
    console.log("backsp")
    let ni = needleInputs[selectedNeedleInput];
    ni = ni.replace(/ /g, "");
    needleInputs[selectedNeedleInput] = ni.substring(0, ni.length - 1);
    setNeedleFields();
  }
});



// start by populating the rows:
setNeedleFields();
clearCurrentRow();