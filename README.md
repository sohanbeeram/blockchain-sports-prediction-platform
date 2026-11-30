# Blockchain Sports Prediction Platform

**Team:** Sohan Beeram, Tejas Raj
**Track:** Technical — Introduction to Blockchain, Final Project

A website where users predict the winners of upcoming football and basketball
games. Each prediction is stored on a blockchain by a Solidity smart contract,
and a leaderboard ranks users by prediction accuracy.

## Deliverables

- Website displays sports matchups read from the contract
- Users can submit predictions (one per game, locked at game start)
- Smart contract stores predictions on the blockchain
- Leaderboard displays prediction accuracy

## Team contributions

- **Sohan Beeram:** designed and wrote the smart contract and blockchain
  integration (contract, tests, deployment scripts).
- **Tejas Raj:** built the website, user interface, and leaderboard.

## Project structure

```
contracts/SportsPrediction.sol   the smart contract
test/SportsPrediction.test.js    15 automated tests (Hardhat + Chai)
scripts/deploy.js                deploys the contract to a local node
scripts/demo.js                  end-to-end demo on a local chain
frontend/index.html              the web page
frontend/app.js                  wallet connection, game list, leaderboard
frontend/styles.css              page styling
```

## Setup

Requirements: Node.js 18+ and npm. MetaMask is needed in the browser to
submit predictions from the website.

```bash
npm install
```

## Running the tests

```bash
npm test
```

This compiles the contract and runs the full suite: game creation rules,
one-prediction-per-user, prediction locking at game start, owner-only
resolution, one-time settlement (no double counting), accuracy tracking, and
ownership transfer. Expected result: **15 passing**.

## End-to-end demo

```bash
npm run demo
```

Deploys the contract to a fresh local chain, creates two games (Colts vs
Titans, Lakers vs Celtics), records predictions from two users, reports the
results, settles every prediction, and prints the final leaderboard.

## Running the website locally

1. Start a local blockchain in one terminal:

   ```bash
   npx hardhat node
   ```

2. Deploy the contract to it in a second terminal:

   ```bash
   npm run deploy
   ```

3. Copy the printed contract address into `CONFIG.contractAddress` in
   `frontend/app.js` (on a fresh local node the first deployment lands at
   `0x5FbDB2315678afecb367f032d93F642f64180aa3`, which is already the default).

4. Serve the frontend and open it in a browser:

   ```bash
   npx serve frontend
   # or: python3 -m http.server 8000 --directory frontend
   ```

5. In MetaMask, add the local network (RPC `http://127.0.0.1:8545`, chain ID
   31337) and import one of the test accounts printed by `npx hardhat node`.
   Click **Connect Wallet**, then pick a winner on any open game.

Games are created by the contract owner with `createGame(sport, homeTeam,
awayTeam, startTime)`. After a game starts, the owner reports the result with
`resolveGame(gameId, winner)`, and anyone can score predictions with
`settle(gameId, user)`.

## Architecture

A static frontend (HTML, JavaScript, ethers.js) connects through MetaMask to
the `SportsPrediction` contract. The contract stores games (sport, teams,
start time, winner), each user's pick per game, and per-user stats (correct
picks and picks scored). After a game is resolved, `settle(gameId, user)`
compares the stored pick with the winner and updates the user's stats exactly
once. The leaderboard is read with `getLeaderboard()` and sorted in the
browser to save gas. Development and testing use Hardhat on a local
blockchain.

## Security considerations

- **Access control:** only the owner can create games, report winners, or
  transfer ownership.
- **Prediction integrity:** one prediction per user per game; predictions
  revert after the start time or once the game is resolved.
- **No double counting:** a `settled` mapping ensures each prediction is
  scored exactly once.
- **No funds at risk:** the contract holds and sends no ETH, removing
  reentrancy and payout attack surface. Solidity 0.8 checked arithmetic
  prevents overflow.
- **Input validation:** custom errors for invalid picks, unknown games,
  empty team names, past start times, and zero-address ownership transfer.
- **Frontend:** all contract-provided text is HTML-escaped to prevent XSS.
- **Known limitation:** the owner is a trusted oracle for results. A
  production version would use a decentralized oracle such as Chainlink.

## License

MIT
