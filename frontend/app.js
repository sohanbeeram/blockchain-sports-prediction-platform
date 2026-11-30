// Blockchain Sports Prediction Platform - frontend logic
//
// Reads games and the leaderboard from the SportsPrediction contract and
// submits predictions through MetaMask. All text that comes from the
// contract (sport and team names) is HTML-escaped before it is rendered.

const CONFIG = {
  // Address of the deployed SportsPrediction contract.
  // Default below is the first deployment address on a fresh local
  // Hardhat node; replace it after running `npm run deploy`.
  contractAddress: "0x5FbDB2315678afecb367f032d93F642f64180aa3",
  // Used for read-only access when MetaMask is not available.
  readOnlyRpc: "http://127.0.0.1:8545",
};

const ABI = [
  "function gameCount() view returns (uint256)",
  "function games(uint256) view returns (string sport, string homeTeam, string awayTeam, uint256 startTime, uint8 winner, bool resolved)",
  "function predictions(uint256 gameId, address user) view returns (uint8)",
  "function submitPrediction(uint256 gameId, uint8 pick)",
  "function getLeaderboard() view returns (address[] addresses, uint256[] correct, uint256[] scored)",
];

const PICK_HOME = 1;
const PICK_AWAY = 2;

let readContract;
let writeContract = null;
let userAddress = null;

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function shortAddress(address) {
  return address.slice(0, 6) + "..." + address.slice(-4);
}

function getReadProvider() {
  if (window.ethereum) return new ethers.BrowserProvider(window.ethereum);
  return new ethers.JsonRpcProvider(CONFIG.readOnlyRpc);
}

async function init() {
  readContract = new ethers.Contract(
    CONFIG.contractAddress,
    ABI,
    getReadProvider()
  );
  document.getElementById("connectBtn").addEventListener("click", connectWallet);
  document.getElementById("refreshBtn").addEventListener("click", refresh);
  await refresh();
}

async function connectWallet() {
  const status = document.getElementById("walletStatus");
  if (!window.ethereum) {
    status.textContent = "MetaMask not found - install it to submit predictions.";
    return;
  }
  try {
    const provider = new ethers.BrowserProvider(window.ethereum);
    const signer = await provider.getSigner();
    userAddress = await signer.getAddress();
    writeContract = new ethers.Contract(CONFIG.contractAddress, ABI, signer);
    status.textContent = "Connected: " + shortAddress(userAddress);
    await refresh();
  } catch (err) {
    status.textContent = "Connection rejected.";
  }
}

async function refresh() {
  await Promise.all([renderGames(), renderLeaderboard()]);
}

async function renderGames() {
  const container = document.getElementById("games");
  const empty = document.getElementById("gamesEmpty");
  container.innerHTML = "";

  let count = 0;
  try {
    count = Number(await readContract.gameCount());
  } catch (err) {
    empty.hidden = false;
    empty.textContent =
      "Could not reach the contract. Start a local node (npx hardhat node), deploy, and check CONFIG.contractAddress in app.js.";
    return;
  }
  empty.hidden = count !== 0;

  const now = Math.floor(Date.now() / 1000);
  for (let i = 0; i < count; i++) {
    const game = await readContract.games(i);
    const start = Number(game.startTime);
    const started = now >= start;
    const winnerName =
      Number(game.winner) === PICK_HOME ? game.homeTeam : game.awayTeam;

    let statusText;
    if (game.resolved) {
      statusText = "Final - " + escapeHtml(winnerName) + " won";
    } else if (started) {
      statusText = "Started - predictions locked";
    } else {
      statusText = "Open - starts " + new Date(start * 1000).toLocaleString();
    }

    let myPick = 0;
    if (userAddress) {
      myPick = Number(await readContract.predictions(i, userAddress));
    }

    const card = document.createElement("div");
    card.className = "game";
    card.innerHTML = `
      <div class="sport">${escapeHtml(game.sport)}</div>
      <div class="matchup">${escapeHtml(game.homeTeam)} vs ${escapeHtml(game.awayTeam)}</div>
      <div class="meta">${statusText}</div>
      <div class="actions"></div>
      ${myPick !== 0 ? `<div class="your-pick">Your pick: ${escapeHtml(myPick === PICK_HOME ? game.homeTeam : game.awayTeam)}</div>` : ""}
    `;

    const actions = card.querySelector(".actions");
    if (!game.resolved && !started) {
      for (const [pick, team] of [
        [PICK_HOME, game.homeTeam],
        [PICK_AWAY, game.awayTeam],
      ]) {
        const btn = document.createElement("button");
        btn.className = "pick";
        btn.textContent = "Pick " + team;
        btn.disabled = !writeContract || myPick !== 0;
        btn.title = !writeContract
          ? "Connect a wallet to predict"
          : myPick !== 0
            ? "You already predicted on this game"
            : "";
        btn.addEventListener("click", () => submitPick(i, pick));
        actions.appendChild(btn);
      }
    }
    container.appendChild(card);
  }
}

async function submitPick(gameId, pick) {
  if (!writeContract) return;
  try {
    const tx = await writeContract.submitPrediction(gameId, pick);
    await tx.wait();
    await refresh();
  } catch (err) {
    alert("Prediction failed: " + (err.shortMessage || err.message));
  }
}

async function renderLeaderboard() {
  const body = document.getElementById("leaderboardBody");
  const empty = document.getElementById("leaderboardEmpty");
  body.innerHTML = "";

  let data;
  try {
    data = await readContract.getLeaderboard();
  } catch (err) {
    empty.hidden = false;
    return;
  }
  const [addresses, correct, scored] = data;
  const rows = addresses.map((address, i) => ({
    address,
    correct: Number(correct[i]),
    scored: Number(scored[i]),
  }));
  rows.sort((a, b) => {
    const accA = a.scored === 0 ? 0 : a.correct / a.scored;
    const accB = b.scored === 0 ? 0 : b.correct / b.scored;
    return accB - accA || b.correct - a.correct || b.scored - a.scored;
  });

  empty.hidden = rows.length !== 0;
  rows.forEach((row, idx) => {
    const pct =
      row.scored === 0 ? "0%" : Math.round((row.correct / row.scored) * 100) + "%";
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${idx + 1}</td>
      <td class="addr" title="${escapeHtml(row.address)}">${escapeHtml(shortAddress(row.address))}</td>
      <td>${row.correct}</td>
      <td>${row.scored}</td>
      <td>${pct}</td>
    `;
    body.appendChild(tr);
  });
}

window.addEventListener("load", init);
