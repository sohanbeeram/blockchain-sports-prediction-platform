const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");

const HOME = 1;
const AWAY = 2;

describe("SportsPrediction", function () {
  let contract;
  let owner, alice, bob, carol;

  beforeEach(async function () {
    [owner, alice, bob, carol] = await ethers.getSigners();
    const Factory = await ethers.getContractFactory("SportsPrediction");
    contract = await Factory.deploy();
    await contract.waitForDeployment();
  });

  // Creates a game starting `offsetSeconds` from the latest block.
  async function createGame(offsetSeconds = 3600, sport = "Football", home = "Colts", away = "Titans") {
    const start = (await time.latest()) + offsetSeconds;
    const tx = await contract.createGame(sport, home, away, start);
    await tx.wait();
    return start;
  }

  describe("games", function () {
    it("lets the owner create games and stores the matchup", async function () {
      const start = await createGame();
      expect(await contract.gameCount()).to.equal(1);

      const game = await contract.games(0);
      expect(game.sport).to.equal("Football");
      expect(game.homeTeam).to.equal("Colts");
      expect(game.awayTeam).to.equal("Titans");
      expect(game.startTime).to.equal(start);
      expect(game.winner).to.equal(0);
      expect(game.resolved).to.equal(false);
    });

    it("rejects game creation by non-owners", async function () {
      const start = (await time.latest()) + 3600;
      await expect(
        contract.connect(alice).createGame("Football", "Colts", "Titans", start)
      ).to.be.revertedWithCustomError(contract, "OnlyOwner");
      expect(await contract.gameCount()).to.equal(0);
    });

    it("rejects empty teams and start times in the past", async function () {
      const future = (await time.latest()) + 3600;
      await expect(
        contract.createGame("Football", "", "Titans", future)
      ).to.be.revertedWithCustomError(contract, "EmptyTeamName");
      await expect(
        contract.createGame("Football", "Colts", "", future)
      ).to.be.revertedWithCustomError(contract, "EmptyTeamName");

      const past = (await time.latest()) - 10;
      await expect(
        contract.createGame("Football", "Colts", "Titans", past)
      ).to.be.revertedWithCustomError(contract, "StartTimeInPast");
      expect(await contract.gameCount()).to.equal(0);
    });
  });

  describe("predictions", function () {
    it("records a prediction and emits an event", async function () {
      await createGame();
      await expect(contract.connect(alice).submitPrediction(0, HOME))
        .to.emit(contract, "PredictionSubmitted")
        .withArgs(0, alice.address, HOME);
      expect(await contract.predictions(0, alice.address)).to.equal(HOME);
    });

    it("allows only one prediction per user per game", async function () {
      await createGame();
      await contract.connect(alice).submitPrediction(0, HOME);
      await expect(
        contract.connect(alice).submitPrediction(0, AWAY)
      ).to.be.revertedWithCustomError(contract, "AlreadyPredicted");
      // the original pick is unchanged
      expect(await contract.predictions(0, alice.address)).to.equal(HOME);
    });

    it("rejects invalid picks and unknown games", async function () {
      await createGame();
      await expect(
        contract.connect(alice).submitPrediction(0, 0)
      ).to.be.revertedWithCustomError(contract, "InvalidPick");
      await expect(
        contract.connect(alice).submitPrediction(0, 3)
      ).to.be.revertedWithCustomError(contract, "InvalidPick");
      await expect(
        contract.connect(alice).submitPrediction(99, HOME)
      ).to.be.revertedWithCustomError(contract, "GameNotFound");
    });

    it("locks predictions once the game starts", async function () {
      const start = await createGame(120);
      await time.increaseTo(start + 1);
      await expect(
        contract.connect(alice).submitPrediction(0, HOME)
      ).to.be.revertedWithCustomError(contract, "PredictionLocked");
    });

    it("lets a user predict on multiple games without duplicate player entries", async function () {
      await createGame();
      await createGame(3600, "Basketball", "Lakers", "Celtics");
      await contract.connect(alice).submitPrediction(0, HOME);
      await contract.connect(alice).submitPrediction(1, AWAY);

      expect(await contract.playerCount()).to.equal(1);
      const [addresses] = await contract.getLeaderboard();
      expect(addresses).to.deep.equal([alice.address]);
    });
  });

  describe("resolution and leaderboard", function () {
    // Two games, three users with a mix of picks; resolves and settles all.
    async function playedSeason() {
      const start0 = await createGame(120); // Colts (home) vs Titans
      const start1 = await createGame(120, "Basketball", "Lakers", "Celtics");

      await contract.connect(alice).submitPrediction(0, HOME); // Colts
      await contract.connect(alice).submitPrediction(1, HOME); // Lakers
      await contract.connect(bob).submitPrediction(0, AWAY); // Titans
      await contract.connect(bob).submitPrediction(1, HOME); // Lakers
      // carol never predicts

      await time.increaseTo(Math.max(start0, start1) + 1);
      await contract.resolveGame(0, HOME); // Colts win
      await contract.resolveGame(1, AWAY); // Celtics win

      for (const user of [alice, bob, carol]) {
        await contract.settle(0, user.address);
        await contract.settle(1, user.address);
      }
    }

    it("only the owner can resolve, and only after the game starts", async function () {
      const start = await createGame(3600);
      await expect(
        contract.connect(alice).resolveGame(0, HOME)
      ).to.be.revertedWithCustomError(contract, "OnlyOwner");
      await expect(contract.resolveGame(0, HOME)).to.be.revertedWithCustomError(
        contract,
        "GameNotStarted"
      );

      await time.increaseTo(start + 1);
      await contract.resolveGame(0, HOME);
      const game = await contract.games(0);
      expect(game.resolved).to.equal(true);
      expect(game.winner).to.equal(HOME);
    });

    it("cannot settle before the game is resolved", async function () {
      await createGame();
      await contract.connect(alice).submitPrediction(0, HOME);
      await expect(contract.settle(0, alice.address)).to.be.revertedWithCustomError(
        contract,
        "NotResolved"
      );
    });

    it("tracks accuracy correctly across users and games", async function () {
      await playedSeason();

      const aliceStats = await contract.getUserStats(alice.address);
      expect(aliceStats.correct).to.equal(1); // Colts right, Lakers wrong
      expect(aliceStats.scored).to.equal(2);

      const bobStats = await contract.getUserStats(bob.address);
      expect(bobStats.correct).to.equal(0); // Titans and Lakers both wrong
      expect(bobStats.scored).to.equal(2);
    });

    it("scores each prediction only once (no double counting)", async function () {
      await playedSeason();
      // settle everything a second time
      for (const user of [alice, bob]) {
        await contract.settle(0, user.address);
        await contract.settle(1, user.address);
      }
      const aliceStats = await contract.getUserStats(alice.address);
      expect(aliceStats.correct).to.equal(1);
      expect(aliceStats.scored).to.equal(2);
    });

    it("does not score users who never predicted", async function () {
      await playedSeason();
      const carolStats = await contract.getUserStats(carol.address);
      expect(carolStats.correct).to.equal(0);
      expect(carolStats.scored).to.equal(0);

      const [addresses] = await contract.getLeaderboard();
      expect(addresses).to.not.include(carol.address);
    });
  });

  describe("ownership", function () {
    it("transfers ownership and blocks the old owner", async function () {
      await contract.transferOwnership(alice.address);
      expect(await contract.owner()).to.equal(alice.address);

      const start = (await time.latest()) + 3600;
      await expect(
        contract.createGame("Football", "Colts", "Titans", start)
      ).to.be.revertedWithCustomError(contract, "OnlyOwner");
      await contract.connect(alice).createGame("Football", "Colts", "Titans", start);
      expect(await contract.gameCount()).to.equal(1);
    });

    it("rejects transfer to the zero address", async function () {
      await expect(
        contract.transferOwnership(ethers.ZeroAddress)
      ).to.be.revertedWithCustomError(contract, "ZeroAddress");
      expect(await contract.owner()).to.equal(owner.address);
    });
  });
});
