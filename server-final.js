const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const sqlite3 = require('sqlite3').verbose();

const app = express();
app.use(cors());
app.use(express.json());

// Initialize SQLite database
const db = new sqlite3.Database('./ecommerce.db');
console.log('📁 SQLite database: ecommerce.db');

// Create tables
db.serialize(() => {
    db.run(`CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        email TEXT UNIQUE NOT NULL,
        password TEXT NOT NULL,
        isAdmin INTEGER DEFAULT 0
    )`);

    db.run(`CREATE TABLE IF NOT EXISTS orders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        userId INTEGER NOT NULL,
        fullName TEXT NOT NULL,
        address TEXT NOT NULL,
        phone TEXT NOT NULL,
        paymentMethod TEXT NOT NULL,
        products TEXT NOT NULL,
        total REAL NOT NULL,
        status TEXT DEFAULT 'pending',
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);

    console.log('✅ Database tables ready');
});

// Cache for products
let productsCache = null;

// ============ API ROUTES ============

// Health check - UPDATED for SQLite
app.get('/api/health', (req, res) => {
    res.json({ 
        status: 'OK', 
        message: 'Server is running with SQLite',
        database: 'SQLite (No MongoDB needed)',
        timestamp: new Date().toISOString()
    });
});

// Seed database - Load products from FakeStoreAPI
app.post('/api/seed', async (req, res) => {
    try {
        console.log('🌱 Seeding database...');
        
        // Create admin user
        const adminPassword = await bcrypt.hash('admin123', 10);
        db.run(`INSERT OR IGNORE INTO users (name, email, password, isAdmin) VALUES (?, ?, ?, ?)`,
            ['Admin User', 'admin@electrohub.com', adminPassword, 1]);

        // Fetch products from FakeStoreAPI
        const fetch = await import('node-fetch');
        const response = await fetch.default('https://fakestoreapi.com/products');
        const products = await response.json();

        // Cache products
        productsCache = products;

        console.log(`✅ Loaded ${products.length} products`);
        
        res.json({ 
            success: true,
            message: 'Database seeded successfully!',
            productsCount: products.length,
            admin: {
                email: 'admin@electrohub.com',
                password: 'admin123'
            },
            sampleProduct: products[0]?.title
        });
    } catch (error) {
        console.error('Seed error:', error);
        res.status(500).json({ error: error.message });
    }
});

// Get all products
app.get('/api/products', async (req, res) => {
    try {
        if (productsCache) {
            return res.json(productsCache);
        }
        
        // Fetch from API if not cached
        const fetch = await import('node-fetch');
        const response = await fetch.default('https://fakestoreapi.com/products');
        productsCache = await response.json();
        res.json(productsCache);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Get single product
app.get('/api/products/:id', async (req, res) => {
    try {
        if (!productsCache) {
            const fetch = await import('node-fetch');
            const response = await fetch.default('https://fakestoreapi.com/products');
            productsCache = await response.json();
        }
        
        const product = productsCache.find(p => p.id == req.params.id);
        if (!product) {
            return res.status(404).json({ error: 'Product not found' });
        }
        res.json(product);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Register user
app.post('/api/register', async (req, res) => {
    try {
        const { name, email, password } = req.body;
        
        if (!name || !email || !password) {
            return res.status(400).json({ error: 'All fields are required' });
        }
        
        const hashedPassword = await bcrypt.hash(password, 10);
        
        db.run(`INSERT INTO users (name, email, password) VALUES (?, ?, ?)`,
            [name, email, hashedPassword],
            function(err) {
                if (err) {
                    if (err.message.includes('UNIQUE')) {
                        return res.status(400).json({ error: 'Email already exists' });
                    }
                    return res.status(500).json({ error: err.message });
                }
                res.json({ 
                    success: true,
                    message: 'User registered successfully', 
                    userId: this.lastID,
                    name: name,
                    email: email
                });
            });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Login user
app.post('/api/login', (req, res) => {
    const { email, password } = req.body;
    
    if (!email || !password) {
        return res.status(400).json({ error: 'Email and password required' });
    }
    
    db.get(`SELECT * FROM users WHERE email = ?`, [email], async (err, user) => {
        if (err || !user) {
            return res.status(401).json({ error: 'Invalid email or password' });
        }
        
        const validPassword = await bcrypt.compare(password, user.password);
        if (!validPassword) {
            return res.status(401).json({ error: 'Invalid email or password' });
        }
        
        const token = jwt.sign(
            { id: user.id, email: user.email, isAdmin: user.isAdmin === 1 },
            'your-secret-key',
            { expiresIn: '7d' }
        );
        
        res.json({
            success: true,
            message: 'Login successful',
            token,
            user: {
                id: user.id,
                name: user.name,
                email: user.email,
                isAdmin: user.isAdmin === 1
            }
        });
    });
});

// Create order
app.post('/api/orders', (req, res) => {
    const { userId, fullName, address, phone, paymentMethod, products, total } = req.body;
    
    db.run(`INSERT INTO orders (userId, fullName, address, phone, paymentMethod, products, total) 
            VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [userId, fullName, address, phone, paymentMethod, JSON.stringify(products), total],
        function(err) {
            if (err) {
                return res.status(500).json({ error: err.message });
            }
            res.json({ 
                success: true,
                message: 'Order placed successfully!', 
                orderId: this.lastID,
                status: 'pending'
            });
        });
});

// Get user orders
app.get('/api/orders/:userId', (req, res) => {
    db.all(`SELECT * FROM orders WHERE userId = ? ORDER BY createdAt DESC`, 
        [req.params.userId], 
        (err, orders) => {
            if (err) {
                return res.status(500).json({ error: err.message });
            }
            const parsedOrders = orders.map(order => ({
                ...order,
                products: JSON.parse(order.products)
            }));
            res.json(parsedOrders);
        });
});

// Start server
const PORT = 5000;
app.listen(PORT, () => {
    console.log('\n' + '='.repeat(55));
    console.log('🚀 E-COMMERCE BACKEND RUNNING');
    console.log('='.repeat(55));
    console.log(`📡 Server: http://localhost:${PORT}`);
    console.log(`💾 Database: SQLite (No MongoDB needed!)`);
    console.log(`📁 DB File: ecommerce.db`);
    console.log('\n📋 AVAILABLE ENDPOINTS:');
    console.log(`   GET  http://localhost:${PORT}/api/health`);
    console.log(`   GET  http://localhost:${PORT}/api/products`);
    console.log(`   POST http://localhost:${PORT}/api/seed`);
    console.log(`   POST http://localhost:${PORT}/api/register`);
    console.log(`   POST http://localhost:${PORT}/api/login`);
    console.log(`   POST http://localhost:${PORT}/api/orders`);
    console.log('\n💡 QUICK START:');
    console.log(`   1. Seed: http://localhost:${PORT}/api/seed`);
    console.log(`   2. Products: http://localhost:${PORT}/api/products`);
    console.log(`   3. Open shop.html in your browser`);
    console.log('\n🔑 TEST LOGIN (after seeding):');
    console.log(`   Email: admin@electrohub.com`);
    console.log(`   Password: admin123`);
    console.log('='.repeat(55) + '\n');
});