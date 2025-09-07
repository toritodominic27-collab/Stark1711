
const express = require('express');
const fs = require('fs');
const path = require('path');
const cors = require('cors');
const bcrypt = require('bcrypt');
const session = require('express-session');
const config = require('./config');
const http = require('http');
const socketIo = require('socket.io');
require('dotenv').config();

const app = express();
const server = http.createServer(app);
const io = socketIo(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"]
  }
});
const PORT = process.env.PORT || 5000;
const DATA_FILE = path.join(__dirname, 'data.json');

// Ensure data.json exists
if (!fs.existsSync(DATA_FILE)) {
  const initialData = { users: [], deposits: [], withdrawals: [] };
  fs.writeFileSync(DATA_FILE, JSON.stringify(initialData, null, 2), 'utf-8');
  console.log('Created initial data.json file');
}

// Session configuration
app.use(session({
  secret: config.SESSION_SECRET,
  resave: false,
  saveUninitialized: true,
  cookie: { secure: false, maxAge: 24 * 60 * 60 * 1000 }
}));

app.use(cors());
app.use(express.json());
app.use(express.static('public'));

// Investment plans
const PLANS = {
  VIP_0: 0,
  VIP_1: 1,
  VIP_2: 2.5,
  VIP_3: 4,
  VIP_4: 8,
  VIP_5: 10,
  VIP_6: 15,
  VIP_7: 25,
  VIP_8: 35,
  VIP_9: 60,
  VIP_10: 85,
  VIP_11: 100,
  VIP_Bronze: 200,
  VIP_Silver: 400,
  VIP_Golden: 700,
  VIP_Diamond: 1000
};

// Data operations
let dataLock = false;
const dataQueue = [];

async function withDataLock(operation) {
  return new Promise((resolve, reject) => {
    dataQueue.push({ operation, resolve, reject });
    processQueue();
  });
}

async function processQueue() {
  if (dataLock || dataQueue.length === 0) return;
  dataLock = true;

  const { operation, resolve, reject } = dataQueue.shift();
  try {
    const result = await operation();
    resolve(result);
  } catch (error) {
    reject(error);
  } finally {
    dataLock = false;
    processQueue();
  }
}

function readData() {
  if (!fs.existsSync(DATA_FILE)) {
    const initialData = { users: [], deposits: [], withdrawals: [] };
    writeDataSync(initialData);
    return initialData;
  }

  try {
    const data = fs.readFileSync(DATA_FILE, 'utf-8');
    const parsed = JSON.parse(data);
    return parsed.users ? parsed : { users: parsed, deposits: [], withdrawals: [] };
  } catch {
    return { users: [], deposits: [], withdrawals: [] };
  }
}

function writeDataSync(data) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf-8');
}

function generateReferralCode() {
  return Math.random().toString(36).substr(2, 8).toUpperCase();
}

function getClientIP(req) {
  return req.headers['x-forwarded-for'] || req.connection.remoteAddress || req.ip;
}

function requireAuth(req, res, next) {
  if (!req.session.userId) {
    return res.status(401).json({ message: "غير مصرح له" });
  }
  next();
}

// Socket.IO handling
io.on('connection', (socket) => {
  console.log('User connected:', socket.id);
  socket.on('disconnect', () => {
    console.log('User disconnected:', socket.id);
  });
});

// Authentication APIs
app.post('/api/register', async (req, res) => {
  const { username, email, phone, password, referralCode, securityQuestions } = req.body;

  if (!email || !password) {
    return res.status(400).json({ message: "البريد الإلكتروني وكلمة المرور مطلوبان" });
  }

  if (!securityQuestions || !securityQuestions.school || !securityQuestions.pet || 
      !securityQuestions.plan || !securityQuestions.firstDeposit) {
    return res.status(400).json({ message: "جميع الأسئلة الأمنية مطلوبة" });
  }

  try {
    const result = await withDataLock(async () => {
      const data = readData();

      if (data.users.find(u => u.email && u.email.toLowerCase() === email.toLowerCase())) {
        throw new Error("البريد الإلكتروني موجود بالفعل");
      }

      const hashedPassword = await bcrypt.hash(password, 10);
      const userReferralCode = generateReferralCode();

      const newUser = {
        id: Date.now().toString(),
        username: username || email.split('@')[0],
        email,
        phone: phone || '',
        passwordHash: hashedPassword,
        plan: "VIP_0",
        balance: 0,
        trc20: null,
        referralCode: userReferralCode,
        referredBy: referralCode || null,
        referrals: [],
        ipHistory: [getClientIP(req)],
        lastWithdrawalAt: null,
        dayCounter: 0,
        pendingReferralGate: false,
        registeredAt: new Date().toISOString(),
        withdrawalHistory: [],
        securityQuestions: {
          school: securityQuestions.school.toLowerCase().trim(),
          pet: securityQuestions.pet.toLowerCase().trim(),
          plan: securityQuestions.plan,
          firstDeposit: parseInt(securityQuestions.firstDeposit)
        }
      };

      data.users.push(newUser);
      writeDataSync(data);
      return newUser;
    });

    res.status(201).json({ 
      message: "تم تسجيل المستخدم بنجاح",
      referralCode: result.referralCode
    });
  } catch (error) {
    res.status(409).json({ message: error.message });
  }
});

app.post('/api/login', async (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({ message: "البريد الإلكتروني وكلمة المرور مطلوبان" });
  }

  const data = readData();
  const user = data.users.find(u => u.email && u.email.toLowerCase() === email.toLowerCase());

  if (!user) {
    return res.status(401).json({ message: "البريد الإلكتروني أو كلمة المرور غير صحيحة" });
  }

  let validPassword = false;

  if (user.passwordHash) {
    validPassword = await bcrypt.compare(password, user.passwordHash);
  } else if (user.password && user.password === password) {
    validPassword = true;
    // Update to hashed password
    try {
      await withDataLock(async () => {
        const data = readData();
        const userIndex = data.users.findIndex(u => u.id === user.id);
        if (userIndex !== -1) {
          const hashedPassword = await bcrypt.hash(password, 10);
          data.users[userIndex].passwordHash = hashedPassword;
          delete data.users[userIndex].password;
          writeDataSync(data);
        }
      });
    } catch (error) {
      console.error('خطأ في تشفير كلمة المرور:', error);
    }
  }

  if (!validPassword) {
    return res.status(401).json({ message: "البريد الإلكتروني أو كلمة المرور غير صحيحة" });
  }

  req.session.userId = user.id;
  res.json({ 
    message: "تم تسجيل الدخول بنجاح",
    user: {
      id: user.id,
      email: user.email,
      plan: user.plan
    }
  });
});

app.post('/api/logout', (req, res) => {
  req.session.destroy();
  res.json({ message: "تم تسجيل الخروج بنجاح" });
});

// Password reset APIs
app.post('/api/forgot-password-security', async (req, res) => {
  const { email } = req.body;

  if (!email) {
    return res.status(400).json({ message: "البريد الإلكتروني مطلوب" });
  }

  try {
    const data = readData();
    const user = data.users.find(u => u.email && u.email.toLowerCase() === email.toLowerCase());

    if (!user || !user.securityQuestions) {
      return res.status(404).json({ message: "لم يتم العثور على حساب أو أسئلة أمنية" });
    }

    res.json({
      success: true,
      questions: [
        "ما هو اسم أول مدرسة التحقت بها؟",
        "ما هو اسم حيوانك الأليف المفضل؟",
        "ما هي خطة الاستثمار التي تنوي الاشتراك بها؟",
        "ما هو مبلغ أول إيداع تخطط لإيداعه؟ (بالدولار)"
      ]
    });
  } catch (error) {
    res.status(500).json({ message: "حدث خطأ أثناء جلب الأسئلة الأمنية" });
  }
});

app.post('/api/reset-password-security', async (req, res) => {
  const { email, answers, newPassword } = req.body;

  if (!email || !answers || !newPassword) {
    return res.status(400).json({ message: "جميع الحقول مطلوبة" });
  }

  if (newPassword.length < 6) {
    return res.status(400).json({ message: "كلمة المرور يجب أن تكون 6 أحرف على الأقل" });
  }

  try {
    const data = readData();
    const user = data.users.find(u => u.email && u.email.toLowerCase() === email.toLowerCase());

    if (!user || !user.securityQuestions) {
      return res.status(404).json({ message: "المستخدم أو الأسئلة الأمنية غير موجودة" });
    }

    const correctAnswers = [
      answers[0] && answers[0].toLowerCase().trim() === user.securityQuestions.school,
      answers[1] && answers[1].toLowerCase().trim() === user.securityQuestions.pet,
      answers[2] && answers[2] === user.securityQuestions.plan,
      answers[3] && parseInt(answers[3]) === user.securityQuestions.firstDeposit
    ];

    const correctCount = correctAnswers.filter(Boolean).length;

    if (correctCount < 3) {
      return res.status(400).json({ 
        message: `الأجوبة غير صحيحة. يجب الإجابة بشكل صحيح على 3 أسئلة على الأقل من أصل 4` 
      });
    }

    await withDataLock(async () => {
      const data = readData();
      const userIndex = data.users.findIndex(u => u.id === user.id);

      if (userIndex !== -1) {
        const hashedPassword = await bcrypt.hash(newPassword, 10);
        data.users[userIndex].passwordHash = hashedPassword;
        if (data.users[userIndex].password) {
          delete data.users[userIndex].password;
        }
        writeDataSync(data);
      }
    });

    res.json({ 
      message: "تم تحديث كلمة المرور بنجاح",
      correctAnswers: correctCount
    });
  } catch (error) {
    res.status(500).json({ message: "حدث خطأ أثناء تحديث كلمة المرور" });
  }
});

// User profile APIs
app.get('/api/me', requireAuth, (req, res) => {
  const data = readData();
  const user = data.users.find(u => u.id === req.session.userId);

  if (!user) {
    return res.status(404).json({ message: "المستخدم غير موجود" });
  }

  const now = new Date();
  const lastWithdrawal = user.lastWithdrawalAt ? new Date(user.lastWithdrawalAt) : null;
  const nextEligibleAt = lastWithdrawal ? new Date(lastWithdrawal.getTime() + 24 * 60 * 60 * 1000) : now;

  res.json({
    id: user.id,
    email: user.email,
    plan: user.plan || "VIP_0",
    trc20: user.trc20,
    dayCounter: user.dayCounter || 0,
    pendingReferralGate: user.pendingReferralGate || false,
    lastWithdrawalAt: user.lastWithdrawalAt,
    nextEligibleAtISO: nextEligibleAt.toISOString(),
    canWithdraw: now >= nextEligibleAt && !user.pendingReferralGate && user.plan !== "VIP_0",
    dailyProfit: PLANS[user.plan] || 0,
    referralCode: user.referralCode
  });
});

// Current user endpoint
app.get('/api/current-user', (req, res) => {
  let user = null;

  if (req.session.userId) {
    const data = readData();
    user = data.users.find(u => u.id === req.session.userId);
  }

  if (user) {
    res.json({
      id: user.id,
      username: user.username || user.email?.split('@')[0] || 'مستخدم',
      email: user.email,
      referralCount: user.referrals?.length || 0,
      balance: user.balance || 0,
      plan: user.plan,
      accountId: `MRC-${user.id.toString().padStart(5, '0')}`
    });
  } else {
    res.json({
      id: '00000',
      username: 'مستخدم تجريبي',
      email: 'demo@example.com',
      referralCount: 0,
      balance: 0,
      plan: null,
      accountId: 'MRC-00000'
    });
  }
});

// Subscription APIs
app.post('/api/subscribe', requireAuth, async (req, res) => {
  const { plan } = req.body;

  if (!plan || !PLANS[plan] || plan === "VIP_0") {
    return res.status(400).json({ message: "خطة غير صالحة" });
  }

  try {
    await withDataLock(async () => {
      const data = readData();
      const userIndex = data.users.findIndex(u => u.id === req.session.userId);

      if (userIndex === -1) {
        throw new Error("المستخدم غير موجود");
      }

      data.users[userIndex].plan = plan;
      writeDataSync(data);
    });

    res.json({ message: `تم الاشتراك في ${plan} بنجاح` });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// Withdrawal APIs
app.post('/api/withdraw-daily', requireAuth, async (req, res) => {
  const { trc20 } = req.body;

  if (!trc20 || !trc20.startsWith('T')) {
    return res.status(400).json({ message: "عنوان TRC20 غير صالح" });
  }

  try {
    const result = await withDataLock(async () => {
      const data = readData();
      const userIndex = data.users.findIndex(u => u.id === req.session.userId);

      if (userIndex === -1) {
        throw new Error("المستخدم غير موجود");
      }

      const user = data.users[userIndex];

      if (user.plan === "VIP_0") {
        throw new Error("يجب الاشتراك في خطة استثمار أولاً");
      }

      if (user.pendingReferralGate) {
        throw new Error("يجب إحالة شخص يشترك في خطة مساوية أو أعلى للمتابعة");
      }

      const now = new Date();
      if (user.lastWithdrawalAt) {
        const lastWithdrawal = new Date(user.lastWithdrawalAt);
        const timeDiff = now - lastWithdrawal;
        const hoursPassed = timeDiff / (1000 * 60 * 60);

        if (hoursPassed < 24) {
          const hoursLeft = Math.ceil(24 - hoursPassed);
          throw new Error(`يمكن السحب بعد ${hoursLeft} ساعة`);
        }
      }

      user.trc20 = trc20;
      const dailyProfit = PLANS[user.plan];

      if (!user.withdrawalHistory) {
        user.withdrawalHistory = [];
      }

      user.withdrawalHistory.push({
        id: Date.now().toString(),
        type: 'daily_profit',
        amount: dailyProfit,
        address: trc20,
        status: 'completed',
        createdAt: now.toISOString(),
        processedAt: now.toISOString()
      });

      user.lastWithdrawalAt = now.toISOString();
      user.dayCounter += 1;

      if (user.dayCounter === 2) {
        user.pendingReferralGate = true;
      }

      writeDataSync(data);
      return { amount: dailyProfit, address: trc20 };
    });

    res.json({ 
      success: true,
      message: `تم صرف ${result.amount} USDT إلى ${result.address}`,
      amount: result.amount
    });
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
});

// Withdrawal history
app.get('/api/withdrawal-history', requireAuth, (req, res) => {
  const data = readData();
  const user = data.users.find(u => u.id === req.session.userId);

  if (!user) {
    return res.status(404).json({ message: "المستخدم غير موجود" });
  }

  const withdrawalHistory = user.withdrawalHistory || [];

  res.json({
    success: true,
    withdrawals: withdrawalHistory.map(w => ({
      id: w.id,
      type: w.type,
      amount: w.amount,
      address: w.address ? `${w.address.substring(0, 10)}...${w.address.substring(-8)}` : '',
      status: w.status,
      createdAt: w.createdAt,
      processedAt: w.processedAt
    }))
  });
});

// Other APIs
app.get('/api/referral-link', requireAuth, (req, res) => {
  const data = readData();
  const user = data.users.find(u => u.id === req.session.userId);

  if (!user) {
    return res.status(404).json({ message: "المستخدم غير موجود" });
  }

  const baseUrl = req.protocol + '://' + req.get('host');
  const referralLink = `${baseUrl}/?ref=${user.referralCode}`;

  res.json({
    referralCode: user.referralCode,
    referralLink: referralLink
  });
});

app.get('/api/depositAddress', (req, res) => {
  res.json({ 
    success: true, 
    address: config.TRC20_ADDRESS
  });
});

app.get('/api/balance', (req, res) => {
  res.json({
    success: true,
    balance: 0,
    availableBalance: 0
  });
});

app.get('/api/transactions', (req, res) => {
  res.json({
    success: true,
    deposits: [],
    withdrawals: []
  });
});

app.get('/api/networkInfo', (req, res) => {
  res.json({
    network: config.TRON_NETWORK,
    usdtContract: config.USDT_CONTRACT
  });
});

app.get('/health', (req, res) => {
  res.json({ status: 'OK', timestamp: new Date().toISOString() });
});

// Error handling
process.on('uncaughtException', (error) => {
  console.error('Uncaught Exception:', error);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

// Start server
server.listen(PORT, '0.0.0.0', (err) => {
  if (err) {
    console.error('Server failed to start:', err);
    process.exit(1);
  }
  console.log(`✅ MERAC Server running at http://0.0.0.0:${PORT}`);
  console.log(`✅ Environment: ${process.env.NODE_ENV || 'production'}`);
  console.log(`✅ Data file: ${DATA_FILE}`);
  console.log('🚀 Server started successfully!');
});
