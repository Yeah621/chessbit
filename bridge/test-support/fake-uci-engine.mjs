// A tiny UCI engine for the bridge tests: answers the handshake, echoes setoption
// (so order can be checked), answers go with one info line and a bestmove.
import readline from "node:readline";

console.log(`info string pid ${process.pid}`);
const rl = readline.createInterface({ input: process.stdin });
rl.on("line", (line) => {
  const word = line.trim().split(/\s+/, 1)[0];
  if (word === "uci") {
    console.log("id name FakeFish 1.0");
    console.log("option name Threads type spin default 1 min 1 max 64");
    console.log("option name Hash type spin default 16 min 1 max 4096");
    console.log("option name MultiPV type spin default 1 min 1 max 5");
    console.log("option name UCI_LimitStrength type check default false");
    console.log("option name UCI_Elo type spin default 1500 min 1000 max 2800");
    console.log("option name EvalFile type string default x.nnue");
    console.log("uciok");
  } else if (word === "isready") console.log("readyok");
  else if (word === "setoption") console.log(`info string ${line.trim()}`);
  else if (word === "go") {
    console.log("info depth 1 multipv 1 score cp 20 nodes 10 nps 1000 pv e2e4");
    console.log("bestmove e2e4");
  } else if (word === "stop") console.log("bestmove e2e4");
  else if (word === "quit") process.exit(0);
  else if (word !== "position" && word !== "ucinewgame") console.log(`info string unknown command: ${line.trim()}`);
});
