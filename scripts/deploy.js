const { ethers } = require("hardhat");

async function main() {
  const [deployer] = await ethers.getSigners();
  console.log("Deploying SportsPrediction with account:", deployer.address);

  const Factory = await ethers.getContractFactory("SportsPrediction");
  const contract = await Factory.deploy();
  await contract.waitForDeployment();

  const address = await contract.getAddress();
  console.log("SportsPrediction deployed to:", address);
  console.log(
    'Next step: put this address in frontend/app.js (CONFIG.contractAddress).'
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
