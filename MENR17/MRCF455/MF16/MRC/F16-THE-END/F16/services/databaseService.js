const fs = require('fs');
const path = require('path');
const config = require('../config');

class DatabaseService {
  constructor() {
    this.dataFile = path.join(__dirname, '..', 'data.json');
    this.ensureDataFile();
  }

  ensureDataFile() {
    if (!fs.existsSync(this.dataFile)) {
      const initialData = {
        users: [],
        deposits: [],
        withdrawals: [],
        transactions: []
      };
      this.writeData(initialData);
      console.log('✅ Created initial data.json file');
    }
  }

  readData() {
    try {
      if (!fs.existsSync(this.dataFile)) {
        this.ensureDataFile();
      }
      const data = fs.readFileSync(this.dataFile, 'utf-8');
      const parsed = JSON.parse(data);
      return {
        users: parsed.users || [],
        deposits: parsed.deposits || [],
        withdrawals: parsed.withdrawals || [],
        transactions: parsed.transactions || []
      };
    } catch (error) {
      console.error('Error reading data file:', error);
      return {
        users: [],
        deposits: [],
        withdrawals: [],
        transactions: []
      };
    }
  }

  writeData(data) {
    try {
      fs.writeFileSync(this.dataFile, JSON.stringify(data, null, 2), 'utf-8');
      return true;
    } catch (error) {
      console.error('Error writing data file:', error);
      return false;
    }
  }

  // User methods
  async createUser(userData) {
    const data = this.readData();
    const newUser = {
      id: Date.now().toString(),
      createdAt: new Date().toISOString(),
      ...userData
    };
    data.users.push(newUser);
    this.writeData(data);
    return newUser;
  }

  async getUserById(userId) {
    const data = this.readData();
    return data.users.find(user => user.id === userId);
  }

  async getUserByEmail(email) {
    const data = this.readData();
    return data.users.find(user => user.email && user.email.toLowerCase() === email.toLowerCase());
  }

  async updateUser(userId, updateData) {
    const data = this.readData();
    const userIndex = data.users.findIndex(user => user.id === userId);
    if (userIndex !== -1) {
      data.users[userIndex] = { ...data.users[userIndex], ...updateData };
      this.writeData(data);
      return data.users[userIndex];
    }
    return null;
  }

  // Transaction methods
  async getAllUserAddresses() {
    const data = this.readData();
    return data.users
      .filter(user => user.trc20)
      .map(user => ({ user_id: user.id, address: user.trc20 }));
  }

  async getUserBalance(userId) {
    const user = await this.getUserById(userId);
    return user ? (user.balance || 0) : 0;
  }

  async getUserDeposits(userId) {
    const data = this.readData();
    return data.deposits.filter(deposit => deposit.userId === userId);
  }

  async createDeposit(depositData) {
    const data = this.readData();
    const newDeposit = {
      id: Date.now().toString(),
      createdAt: new Date().toISOString(),
      status: 'pending',
      ...depositData
    };
    data.deposits.push(newDeposit);
    this.writeData(data);
    return newDeposit;
  }

  async updateDeposit(depositId, updateData) {
    const data = this.readData();
    const depositIndex = data.deposits.findIndex(deposit => deposit.id === depositId);
    if (depositIndex !== -1) {
      data.deposits[depositIndex] = { ...data.deposits[depositIndex], ...updateData };
      this.writeData(data);
      return data.deposits[depositIndex];
    }
    return null;
  }
}

module.exports = new DatabaseService();