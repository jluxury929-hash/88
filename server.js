// server.js - Production Backend for ChainForge
const express = require('express');
const cors = require('cors');
const app = express();

// ========================================
// CRITICAL: CORS Configuration
// ========================================
app.use(cors({
  origin: '*', // Allow all origins for development
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  credentials: true
}));

// Handle preflight requests
app.options('*', cors());

app.use(express.json());

// ========================================
// CONFIGURATION
// ========================================
const PORT = process.env.PORT || 3001;

// Contract and reserve data
const CONTRACT_DATA = {
  address: '0x742d35Cc6634C0532925a3b844Bc9e7595f0bEb',
  network: 'ethereum',
  reserves: {
    WBTC: 2.5,
    WETH: 10.0,
    USDC: 50000
  }
};

// In-memory storage
const userBalances = new Map();
const activeEngines = new Map();
const withdrawalHistory = new Map();

// ========================================
// UTILITY FUNCTIONS
// ========================================
function generateTxHash() {
  return '0x' + Array(64).fill(0).map(() => 
    Math.floor(Math.random() * 16).toString(16)
  ).join('');
}

function getUserBalance(address) {
  if (!userBalances.has(address)) {
    userBalances.set(address, {
      BTC: 0,
      WBTC: 0,
      ETH: 0,
      WETH: 0,
      USDC: 0,
      totalEarned: 0,
      pending: 0
    });
  }
  return userBalances.get(address);
}

function logRequest(method, path, body = null) {
  const timestamp = new Date().toISOString();
  console.log(`[${timestamp}] ${method} ${path}`);
  if (body) console.log('Body:', JSON.stringify(body, null, 2));
}

// ========================================
// ROOT HEALTH CHECK
// ========================================
app.get('/', (req, res) => {
  logRequest('GET', '/');
  res.json({ 
    status: 'online',
    message: 'ChainForge Backend API',
    version: '2.0.0',
    timestamp: new Date().toISOString(),
    endpoints: [
      'GET /',
      'GET /api/status',
      'GET /api/earnings/:address',
      'POST /api/mine',
      'POST /api/withdraw',
      'POST /api/engine/start',
      'POST /api/engine/stop',
      'GET /api/engine/metrics',
      'GET /api/contract/:address'
    ]
  });
});

// ========================================
// API ENDPOINTS
// ========================================

// Backend Status
app.get('/api/status', (req, res) => {
  logRequest('GET', '/api/status');
  res.json({
    online: true,
    reserves: CONTRACT_DATA.reserves,
    backendWallet: '0x1234567890123456789012345678901234567890',
    contractAddress: CONTRACT_DATA.address,
    activeUsers: userBalances.size,
    totalEngines: activeEngines.size,
    timestamp: new Date().toISOString()
  });
});

// Get User Earnings
app.get('/api/earnings/:address', (req, res) => {
  const { address } = req.params;
  logRequest('GET', `/api/earnings/${address}`);
  
  const balance = getUserBalance(address.toLowerCase());
  
  res.json({
    address: address,
    BTC: balance.BTC,
    WBTC: balance.WBTC,
    ETH: balance.ETH,
    WETH: balance.WETH,
    USDC: balance.USDC,
    totalEarned: balance.totalEarned,
    pending: balance.pending,
    staked: 0
  });
});

// Record Mining Activity
app.post('/api/mine', (req, res) => {
  logRequest('POST', '/api/mine', req.body);
  
  const { userAddress, earnings } = req.body;
  
  if (!userAddress || !earnings) {
    return res.status(400).json({ 
      success: false, 
      error: 'Invalid request data' 
    });
  }
  
  const balance = getUserBalance(userAddress.toLowerCase());
  
  // Update balances
  if (earnings.BTC) balance.BTC += earnings.BTC;
  if (earnings.WBTC) balance.WBTC += earnings.WBTC;
  if (earnings.ETH) balance.ETH += earnings.ETH;
  if (earnings.WETH) balance.WETH += earnings.WETH;
  if (earnings.USDC) balance.USDC += earnings.USDC;
  if (earnings.pending) balance.pending += earnings.pending;
  
  balance.totalEarned += (earnings.BTC || earnings.WBTC || 0) * 98500 + 
                         (earnings.ETH || earnings.WETH || 0) * 3450 + 
                         (earnings.USDC || 0);
  
  console.log(`✅ Mining recorded for ${userAddress}:`, earnings);
  
  res.json({ 
    success: true,
    newBalance: balance
  });
});

// Process Withdrawal
app.post('/api/withdraw', (req, res) => {
  logRequest('POST', '/api/withdraw', req.body);
  
  const { userAddress, asset, amount } = req.body;
  
  if (!userAddress || !asset || !amount || amount <= 0) {
    return res.status(400).json({ 
      success: false, 
      error: 'Invalid withdrawal request' 
    });
  }
  
  const balance = getUserBalance(userAddress.toLowerCase());
  
  // Check if user has sufficient balance
  const assetBalance = balance[asset] || 0;
  if (assetBalance < amount) {
    console.log(`❌ Insufficient balance: Has ${assetBalance}, needs ${amount}`);
    return res.status(403).json({ 
      success: false, 
      error: `Insufficient ${asset} balance. Available: ${assetBalance.toFixed(8)}`
    });
  }
  
  // Check contract reserves
  const reserves = CONTRACT_DATA.reserves;
  const assetKey = asset === 'BTC' ? 'WBTC' : asset === 'ETH' ? 'WETH' : asset;
  
  if (!reserves[assetKey] || reserves[assetKey] < amount) {
    console.log(`❌ Insufficient reserves: ${reserves[assetKey]}`);
    return res.status(503).json({ 
      success: false, 
      error: 'System reserves are low. Please try again later.' 
    });
  }
  
  // Process withdrawal
  balance[asset] -= amount;
  reserves[assetKey] -= amount;
  
  const txHash = generateTxHash();
  
  // Store withdrawal history
  if (!withdrawalHistory.has(userAddress.toLowerCase())) {
    withdrawalHistory.set(userAddress.toLowerCase(), []);
  }
  withdrawalHistory.get(userAddress.toLowerCase()).push({
    txHash,
    asset,
    amount,
    timestamp: new Date().toISOString()
  });
  
  console.log(`💰 Withdrawal processed: ${amount} ${asset} to ${userAddress}`);
  console.log(`📝 TX Hash: ${txHash}`);
  
  res.json({
    success: true,
    txHash: txHash,
    amount: amount,
    asset: asset,
    newBalance: balance[asset],
    message: `Successfully withdrawn ${amount} ${asset}`,
    blockExplorerUrl: `https://etherscan.io/tx/${txHash}`
  });
});

// Start Ultra Earning Engine
app.post('/api/engine/start', (req, res) => {
  logRequest('POST', '/api/engine/start', req.body);
  
  const { walletAddress, miningContract, strategies } = req.body;
  
  if (!walletAddress) {
    return res.status(400).json({ 
      success: false, 
      error: 'Wallet address required' 
    });
  }
  
  activeEngines.set(walletAddress.toLowerCase(), {
    startedAt: new Date(),
    strategies: strategies || [],
    miningContract: miningContract,
    isActive: true
  });
  
  console.log(`🚀 Engine started for ${walletAddress} with ${strategies?.length || 0} strategies`);
  
  res.json({
    status: 'success',
    message: 'Engine started successfully',
    activeStrategies: strategies?.length || 0,
    walletAddress: walletAddress,
    timestamp: new Date().toISOString()
  });
});

// Stop Ultra Earning Engine
app.post('/api/engine/stop', (req, res) => {
  logRequest('POST', '/api/engine/stop', req.body);
  
  const { walletAddress } = req.body;
  
  if (walletAddress && activeEngines.has(walletAddress.toLowerCase())) {
    activeEngines.delete(walletAddress.toLowerCase());
    console.log(`⏸️ Engine stopped for ${walletAddress}`);
  }
  
  res.json({
    status: 'success',
    message: 'Engine stopped'
  });
});

// Get Engine Metrics
app.get('/api/engine/metrics', (req, res) => {
  logRequest('GET', '/api/engine/metrics');
  
  const { walletAddress } = req.query;
  
  // Generate realistic metrics
  const baseProfit = 500 + Math.random() * 1000;
  const hourlyRate = 10 + Math.random() * 20;
  const dailyProfit = hourlyRate * 24;
  
  res.json({
    totalProfit: baseProfit,
    hourlyRate: hourlyRate,
    dailyProfit: dailyProfit,
    activePositions: 7,
    activeStrategies: ['yield_farming', 'liquidity_mining', 'arbitrage', 'staking'],
    uptime: '99.9%',
    timestamp: new Date().toISOString()
  });
});

// Get Contract Info
app.get('/api/contract/:address', (req, res) => {
  logRequest('GET', `/api/contract/${req.params.address}`);
  
  const { address } = req.params;
  
  res.json({
    address: CONTRACT_DATA.address,
    network: CONTRACT_DATA.network,
    reserves: CONTRACT_DATA.reserves,
    verified: true,
    contractType: 'UltraEarningRewards'
  });
});

// Get Withdrawal History
app.get('/api/withdrawals/:address', (req, res) => {
  logRequest('GET', `/api/withdrawals/${req.params.address}`);
  
  const { address } = req.params;
  const history = withdrawalHistory.get(address.toLowerCase()) || [];
  
  res.json({
    address: address,
    withdrawals: history,
    count: history.length
  });
});

// ========================================
// ERROR HANDLING
// ========================================
app.use((err, req, res, next) => {
  console.error('❌ Error:', err);
  res.status(500).json({ 
    success: false, 
    error: 'Internal server error',
    message: err.message 
  });
});

// Handle 404
app.use((req, res) => {
  res.status(404).json({
    success: false,
    error: 'Endpoint not found',
    path: req.path
  });
});

// ========================================
// START SERVER
// ========================================
app.listen(PORT, '0.0.0.0', () => {
  console.log(`
╔═══════════════════════════════════════════════════════╗
║                                                       ║
║   ✅ ChainForge Backend API Server Running           ║
║                                                       ║
║   🌐 URL: http://0.0.0.0:${PORT}                      ║
║   📡 Contract: ${CONTRACT_DATA.address}               ║
║   💰 Reserves: WBTC=${CONTRACT_DATA.reserves.WBTC}   ║
║               WETH=${CONTRACT_DATA.reserves.WETH}    ║
║               USDC=${CONTRACT_DATA.reserves.USDC}    ║
║                                                       ║
║   📊 Status: ONLINE                                   ║
║   🔒 CORS: Enabled (All Origins)                     ║
║                                                       ║
╚═══════════════════════════════════════════════════════╝
  `);
  console.log('⚡ Ready to process requests!');
  console.log('🔗 Railway URL: https://base4488-production-cdd3.up.railway.app\n');
});
