const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const app = express();
app.use(cors());
app.use(express.json());

// Use LOCAL MongoDB instead of Atlas
const MONGODB_URI = 'mongodb://localhost:27017/ecommerce';

console.log('🔄 Connecting to Local MongoDB...');

mongoose.connect(MONGODB_URI)
    .then(() => console.log('✅ Connected to Local MongoDB!'))
    .catch(err => {
        console.error('❌ Error:', err.message);
        console.log('\n💡 To fix this, start MongoDB first:');
        console.log('   1. Open PowerShell as Administrator');
        console.log('   2. Run: & "C:\\Program Files\\MongoDB\\Server\\7.0\\bin\\mongod.exe" --dbpath C:\\data\\db\n');
    });

// Schemas
const userSchema = new mongoose.Schema({
    name: String,
    email: { type: String, unique: true },
    password: String,
    isAdmin: { type: Boolean, default: false }
});

const productSchema = new mongoose.Schema({
    title: String,
    price: Number,
    description: String,
    image: String,
    category: String,
    stock: Number
});

const orderSchema = new mongoose.Schema({
    userId: mongoose.Schema.Types.ObjectId,
    fullName: String,
    address: String,
    phone: String,
    paymentMethod: String,
    products: Array,
    total: Number,
    status: { type: String, default: 'pending' },
    createdAt: { type: Date, default: Date.now }
});

const User = mongoose.model('User', userSchema);
const Product = mongoose.model('Product', productSchema);
const Order = mongoose.model('Order', orderSchema);

// Auth Middleware
const authMiddleware = async (req, res, next) => {
    try {
        const token = req.header('Authorization')?.replace('Bearer ', '');
        if (!token) return res.status(401).json({ error: 'No token' });
        const decoded = jwt.verify(token, 'secret_key');
        const user = await User.findById(decoded.id);
        if (!user) return res.status(401).json({ error: 'User not found' });
        req.user = user;
        next();
    } catch (err) {
        res.status(401).json({ error: 'Invalid token' });
    }
};

// Register
app.post('/api/register', async (req, res) => {
    try {
        const { name, email, password } = req.body;
        const existing = await User.findOne({ email });
        if (existing) return res.status(400).json({ error: 'Email exists' });
        
        const hashedPassword = await bcrypt.hash(password, 10);
        const user = new User({ name, email, password: hashedPassword });
        await user.save();
        res.json({ message: 'User registered', userId: user._id });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Login
app.post('/api/login', async (req, res) => {
    try {
        const { email, password } = req.body;
        const user = await User.findOne({ email });
        if (!user) return res.status(401).json({ error: 'Invalid credentials' });
        
        const valid = await bcrypt.compare(password, user.password);
        if (!valid) return res.status(401).json({ error: 'Invalid credentials' });
        
        const token = jwt.sign({ id: user._id, isAdmin: user.isAdmin }, 'secret_key');
        res.json({ token, user: { id: user._id, name: user.name, email: user.email, isAdmin: user.isAdmin } });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Get products
app.get('/api/products', async (req, res) => {
    try {
        let products = await Product.find();
        if (products.length === 0) {
            console.log('📦 Fetching products from FakeStoreAPI...');
            const fetch = await import('node-fetch');
            const response = await fetch.default('https://fakestoreapi.com/products');
            const apiProducts = await response.json();
            
            products = await Product.insertMany(apiProducts.map(p => ({
                title: p.title,
                price: p.price,
                description: p.description,
                image: p.image,
                category: p.category,
                stock: Math.floor(Math.random() * 50) + 10
            })));
            console.log(`✅ Added ${products.length} products`);
        }
        res.json(products);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Get single product
app.get('/api/products/:id', async (req, res) => {
    try {
        const product = await Product.findById(req.params.id);
        if (!product) return res.status(404).json({ error: 'Product not found' });
        res.json(product);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Create order
app.post('/api/orders', authMiddleware, async (req, res) => {
    try {
        const order = new Order({ ...req.body, userId: req.user._id });
        await order.save();
        res.json({ message: 'Order placed!', orderId: order._id });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Get user orders
app.get('/api/orders', authMiddleware, async (req, res) => {
    try {
        const orders = await Order.find({ userId: req.user._id }).sort({ createdAt: -1 });
        res.json(orders);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Seed database
app.post('/api/seed', async (req, res) => {
    try {
        await Product.deleteMany({});
        const fetch = await import('node-fetch');
        const response = await fetch.default('https://fakestoreapi.com/products');
        const apiProducts = await response.json();
        
        const products = await Product.insertMany(apiProducts.map(p => ({
            title: p.title,
            price: p.price,
            description: p.description,
            image: p.image,
            category: p.category,
            stock: Math.floor(Math.random() * 50) + 10
        })));
        
        const adminExists = await User.findOne({ email: 'admin@electrohub.com' });
        if (!adminExists) {
            const hashedPassword = await bcrypt.hash('admin123', 10);
            await User.create({ name: 'Admin', email: 'admin@electrohub.com', password: hashedPassword, isAdmin: true });
            console.log('✅ Admin user created');
        }
        
        res.json({ message: `Seeded ${products.length} products` });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Health check
app.get('/api/health', (req, res) => {
    res.json({ status: 'OK', mongodb: mongoose.connection.readyState === 1 ? 'Connected' : 'Disconnected' });
});

const PORT = 5000;
app.listen(PORT, () => {
    console.log(`\n🚀 Server on http://localhost:${PORT}`);
    console.log('✅ Server is running!\n');
});