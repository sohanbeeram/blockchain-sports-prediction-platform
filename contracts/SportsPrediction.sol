// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title SportsPrediction
/// @notice Stores sports games and user predictions on-chain and tracks
///         prediction accuracy for a leaderboard.
/// @dev The contract holds no funds. The owner acts as the results oracle:
///      only the owner can create games, report winners, or transfer
///      ownership. Each prediction can be settled (scored) exactly once.
contract SportsPrediction {
    // ------------------------------------------------------------------
    // Custom errors
    // ------------------------------------------------------------------
    error OnlyOwner();
    error ZeroAddress();
    error EmptyTeamName();
    error StartTimeInPast();
    error GameNotFound(uint256 gameId);
    error InvalidPick(uint8 pick);
    error InvalidWinner(uint8 winner);
    error AlreadyPredicted(uint256 gameId, address user);
    error PredictionLocked(uint256 gameId);
    error GameNotStarted(uint256 gameId);
    error GameAlreadyResolved(uint256 gameId);
    error NotResolved(uint256 gameId);

    // ------------------------------------------------------------------
    // Types and constants
    // ------------------------------------------------------------------
    uint8 public constant PICK_NONE = 0;
    uint8 public constant PICK_HOME = 1;
    uint8 public constant PICK_AWAY = 2;

    struct Game {
        string sport;
        string homeTeam;
        string awayTeam;
        uint256 startTime;
        uint8 winner; // PICK_NONE until resolved, then PICK_HOME or PICK_AWAY
        bool resolved;
    }

    struct UserStats {
        uint256 correct; // predictions scored as correct
        uint256 scored; // predictions settled so far
    }

    // ------------------------------------------------------------------
    // State
    // ------------------------------------------------------------------
    address public owner;

    Game[] public games;

    /// gameId => user => pick (PICK_NONE if the user has not predicted)
    mapping(uint256 => mapping(address => uint8)) public predictions;

    /// gameId => user => whether that prediction has already been scored
    mapping(uint256 => mapping(address => bool)) public settled;

    /// user => lifetime accuracy stats
    mapping(address => UserStats) public stats;

    /// user => whether the user is already in the players list
    mapping(address => bool) public isPlayer;

    /// every address that has ever submitted a prediction
    address[] public players;

    // ------------------------------------------------------------------
    // Events
    // ------------------------------------------------------------------
    event GameCreated(
        uint256 indexed gameId,
        string sport,
        string homeTeam,
        string awayTeam,
        uint256 startTime
    );
    event PredictionSubmitted(uint256 indexed gameId, address indexed user, uint8 pick);
    event GameResolved(uint256 indexed gameId, uint8 winner);
    event PredictionSettled(uint256 indexed gameId, address indexed user, bool correct);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);

    constructor() {
        owner = msg.sender;
    }

    modifier onlyOwner() {
        if (msg.sender != owner) revert OnlyOwner();
        _;
    }

    // ------------------------------------------------------------------
    // Ownership
    // ------------------------------------------------------------------
    function transferOwnership(address newOwner) external onlyOwner {
        if (newOwner == address(0)) revert ZeroAddress();
        address previousOwner = owner;
        owner = newOwner;
        emit OwnershipTransferred(previousOwner, newOwner);
    }

    // ------------------------------------------------------------------
    // Games
    // ------------------------------------------------------------------
    function createGame(
        string calldata sport,
        string calldata homeTeam,
        string calldata awayTeam,
        uint256 startTime
    ) external onlyOwner returns (uint256 gameId) {
        if (bytes(homeTeam).length == 0 || bytes(awayTeam).length == 0) {
            revert EmptyTeamName();
        }
        if (startTime <= block.timestamp) revert StartTimeInPast();

        games.push(
            Game({
                sport: sport,
                homeTeam: homeTeam,
                awayTeam: awayTeam,
                startTime: startTime,
                winner: PICK_NONE,
                resolved: false
            })
        );
        gameId = games.length - 1;
        emit GameCreated(gameId, sport, homeTeam, awayTeam, startTime);
    }

    function gameCount() external view returns (uint256) {
        return games.length;
    }

    // ------------------------------------------------------------------
    // Predictions
    // ------------------------------------------------------------------
    /// @notice Record the caller's pick for a game. One pick per user per
    ///         game, and picks lock at the game's start time.
    /// @param pick PICK_HOME (1) or PICK_AWAY (2)
    function submitPrediction(uint256 gameId, uint8 pick) external {
        if (gameId >= games.length) revert GameNotFound(gameId);
        if (pick != PICK_HOME && pick != PICK_AWAY) revert InvalidPick(pick);

        Game storage game = games[gameId];
        if (game.resolved || block.timestamp >= game.startTime) {
            revert PredictionLocked(gameId);
        }
        if (predictions[gameId][msg.sender] != PICK_NONE) {
            revert AlreadyPredicted(gameId, msg.sender);
        }

        predictions[gameId][msg.sender] = pick;
        if (!isPlayer[msg.sender]) {
            isPlayer[msg.sender] = true;
            players.push(msg.sender);
        }
        emit PredictionSubmitted(gameId, msg.sender, pick);
    }

    // ------------------------------------------------------------------
    // Resolution and scoring
    // ------------------------------------------------------------------
    /// @notice Report the final winner of a game. Only the owner, and only
    ///         once the game has started.
    function resolveGame(uint256 gameId, uint8 winner) external onlyOwner {
        if (gameId >= games.length) revert GameNotFound(gameId);
        if (winner != PICK_HOME && winner != PICK_AWAY) {
            revert InvalidWinner(winner);
        }
        Game storage game = games[gameId];
        if (game.resolved) revert GameAlreadyResolved(gameId);
        if (block.timestamp < game.startTime) revert GameNotStarted(gameId);

        game.winner = winner;
        game.resolved = true;
        emit GameResolved(gameId, winner);
    }

    /// @notice Score one user's prediction for a resolved game. Each
    ///         prediction is scored exactly once; calling settle again, or
    ///         settling a user who never predicted, changes nothing.
    function settle(uint256 gameId, address user) external {
        if (gameId >= games.length) revert GameNotFound(gameId);
        Game storage game = games[gameId];
        if (!game.resolved) revert NotResolved(gameId);
        if (settled[gameId][user]) return;

        uint8 pick = predictions[gameId][user];
        if (pick == PICK_NONE) return; // user never predicted on this game

        settled[gameId][user] = true;
        stats[user].scored += 1;
        bool correct = pick == game.winner;
        if (correct) {
            stats[user].correct += 1;
        }
        emit PredictionSettled(gameId, user, correct);
    }

    // ------------------------------------------------------------------
    // Leaderboard
    // ------------------------------------------------------------------
    function getUserStats(
        address user
    ) external view returns (uint256 correct, uint256 scored) {
        UserStats storage s = stats[user];
        return (s.correct, s.scored);
    }

    function playerCount() external view returns (uint256) {
        return players.length;
    }

    /// @notice All players with their stats, in the order they first
    ///         predicted. Sorting happens in the browser to save gas.
    function getLeaderboard()
        external
        view
        returns (
            address[] memory addresses,
            uint256[] memory correct,
            uint256[] memory scored
        )
    {
        uint256 n = players.length;
        correct = new uint256[](n);
        scored = new uint256[](n);
        for (uint256 i = 0; i < n; i++) {
            correct[i] = stats[players[i]].correct;
            scored[i] = stats[players[i]].scored;
        }
        return (players, correct, scored);
    }
}
