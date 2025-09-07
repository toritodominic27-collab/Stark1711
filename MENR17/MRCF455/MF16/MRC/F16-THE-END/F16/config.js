
module.exports = {
  // Server Configuration
  PORT: process.env.PORT || 5000,
  HOST: '0.0.0.0',
  
  // Session Configuration
  SESSION_SECRET: process.env.SESSION_SECRET || 'merac-session-secret-key-2024-secure',
  
  // TRON Network Configuration
  TRON_NETWORK: process.env.TRON_NETWORK || 'mainnet',
  TRC20_ADDRESS: process.env.COMPANY_TRC20_ADDRESS || 'TR4Z3fYtTgGp5McMcyQrNgGjRL6jQESXBx',
  USDT_CONTRACT: process.env.USDT_CONTRACT_ADDRESS || 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t',
  TRON_API_KEY: process.env.TRON_API_KEY || 'your-trongrid-api-key',
  
  // Database Configuration
  DATABASE_PATH: process.env.DATABASE_PATH || './database.sqlite',
  DATA_FILE_PATH: './data.json',
  
  // Payment Configuration
  MIN_WITHDRAWAL: parseInt(process.env.MIN_WITHDRAWAL) || 10,
  WITHDRAWAL_FEE: parseInt(process.env.WITHDRAWAL_FEE) || 1,
  
  // Email Configuration
  EMAIL_USER: process.env.EMAIL_USER || 'your-email@gmail.com',
  EMAIL_PASSWORD: process.env.EMAIL_PASSWORD || 'your-app-password',
  
  // Security
  BCRYPT_ROUNDS: 12,
  
  // Development
  DEBUG: process.env.DEBUG === 'true' || false,
  NODE_ENV: process.env.NODE_ENV || 'production'
};
