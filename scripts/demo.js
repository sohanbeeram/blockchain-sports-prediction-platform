const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");

const HOME = 1;
const AWAY = 2;

async function main() {
  const [owner, alice, bob] = await ethers.getSigners();

  const Factory = await ethers.getContractFactory("SportsPrediction");
  const contract = await Factory.deploy();
  await contract.waitForDeployment();
  console.log("Deployed:", await contract.getAddress());

  // Two games starting in two minutes.
  const start = (await time.latest()) + 120;
  await contract.createGame("Football", "Colts", "Titans", start);
  await contract.createGame("Basketball", "Lakers", "Celtics", start);
  console.log("Created 2 games");

  // Alice picks the home teams; Bob picks Titans + Lakers.
  await contract.connect(alice).submitPrediction(0, HOME); // Colts
  await contract.connect(alice).submitPrediction(1, HOME); // Lakers
  await contract.connect(bob).submitPrediction(0, AWAY); // Titans
  await contract.connect(bob).submitPrediction(1, HOME); // Lakers
  console.log("Alice picked Colts + Lakers; Bob picked Titans + Lakers");

  // Games are played; the owner reports the real results.
  await time.increaseTo(start + 1);
  await contract.resolveGame(0, HOME); // Colts beat Titans
  await contract.resolveGame(1, AWAY); // Celtics beat Lakers
  console.log("Results: Colts beat Titans, Celtics beat Lakers");

  // Score every prediction.
  for (const user of [alice, bob]) {
    await contract.settle(0, user.address);
    await contract.settle(1, user.address);
  }

  const [addresses, correct, scored] = await contract.getLeaderboard();
  console.log("Leaderboard");
  const rows = addresses.map((address, i) => ({
    address,
    correct: Number(correct[i]),
    scored: Number(scored[i]),
  }));
  rows.sort((a, b) => b.correct - a.correct);
  for (const row of rows) {
    const pct = row.scored === 0 ? 0 : Math.round((row.correct / row.scored) * 100);
    console.log(`${row.address}  ${row.correct}/${row.scored}  (${pct}%)`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
