import 'dotenv/config';
import express from 'express';
import mysql from 'mysql2/promise';
import cors from 'cors';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcrypt';
import { OAuth2Client } from 'google-auth-library';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
const app = express();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Initialize Google OAuth client
const googleClient = new OAuth2Client("175627284623-pl3oarbc99djsl3erhs5a11kfn8tk2qs.apps.googleusercontent.com");

// Middleware
app.use(cors({
    origin: ['http://localhost:5173', 'http://localhost'],
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    credentials: true
}));
app.use(express.json());

// Kết nối MySQL
const pool = mysql.createPool({
    host: 'localhost',
    user: 'root',
    password: 'root',
    database: 'clothing_store',
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
});

const currencyFormatter = new Intl.NumberFormat('vi-VN', {
    style: 'currency',
    currency: 'VND'
});

const stopWords = new Set([
    'va', 'voi', 'cho', 'mot', 'nhung', 'con', 'the', 'nay', 'kia', 'do', 'la', 'thi',
    'ban', 'mua', 'giup', 'tu', 've', 'o', 'khi', 'roi', 'co', 'khong', 'san', 'pham',
    'toi', 'minh', 'em', 'anh', 'chi', 'shop', 'ad', 'gi', 'nao', 'nhat', 'rat', 'muon'
]);

const normalizeText = (value = '') => value
    .toString()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const tokenizeText = (value = '') => normalizeText(value)
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .map(token => token.trim())
    .filter(token => token.length > 1 && !stopWords.has(token));

const buildVector = (value = '') => {
    const vector = new Map();

    tokenizeText(value).forEach(token => {
        vector.set(token, (vector.get(token) || 0) + 1);
    });

    return vector;
};

const cosineSimilarity = (leftVector, rightVector) => {
    if (leftVector.size === 0 || rightVector.size === 0) {
        return 0;
    }

    let dotProduct = 0;
    let leftMagnitude = 0;
    let rightMagnitude = 0;

    leftVector.forEach((leftValue, token) => {
        leftMagnitude += leftValue * leftValue;
        if (rightVector.has(token)) {
            dotProduct += leftValue * rightVector.get(token);
        }
    });

    rightVector.forEach(rightValue => {
        rightMagnitude += rightValue * rightValue;
    });

    const divisor = Math.sqrt(leftMagnitude) * Math.sqrt(rightMagnitude);
    return divisor > 0 ? dotProduct / divisor : 0;
};

const buildProductProfile = (product) => {
    const pieces = [
        product.name,
        product.description,
        product.category,
        product.tags,
        product.material,
        product.style
    ].filter(Boolean);

    return {
        ...product,
        searchableText: pieces.join(' '),
        vector: buildVector(pieces.join(' '))
    };
};

const formatProductReply = (matches) => {
    if (matches.length === 0) {
        return 'Mình chưa tìm thấy sản phẩm thật sự khớp với câu hỏi của bạn. Bạn có thể nói rõ hơn về kiểu dáng, màu sắc hoặc khoảng giá, mình sẽ gợi ý kỹ hơn nhé.';
    }

    const lines = matches.map((item, index) => {
        const priceText = item.price != null ? ` - ${currencyFormatter.format(Number(item.price))}` : '';
        const categoryText = item.category ? ` • ${item.category}` : '';
        return `${index + 1}. ${item.name}${priceText}${categoryText}`;
    });

    return [
        'Mình đã lọc nhanh theo danh mục sản phẩm bạn hỏi, đây là vài lựa chọn phù hợp nhất:',
        ...lines,
        '',
        'Nếu bạn muốn, mình có thể tiếp tục lọc theo ngân sách, màu sắc, chất liệu hoặc phong cách phối đồ.'
    ].join('\n');
};

const defaultChatbotKnowledge = {
    brand: {
        name: 'my-clothing-app',
        assistantName: 'Trợ lý thời trang',
        voice: 'Thân thiện, ngắn gọn, lịch sự, dễ hiểu'
    },
    scope: {
        allowedTopics: [
            'san pham', 'gia', 'mau sac', 'kich co', 'size', 'chat lieu', 'phoi do',
            'bo suu tap', 'khuyen mai', 'don hang', 'thanh toan', 'giao hang', 'doi tra',
            'ho tro', 'tai khoan', 'gio hang', 'checkout', 'website', 'ao', 'quan', 'vay',
            'ao thun', 'ao so mi', 'ao khoac', 'quan jean', 'quan short', 'giay', 'tui', 'phu kien'
        ],
        blockedTopics: [
            'chinh tri', 'co phieu', 'dau tu', 'y te', 'phap luat', 'lap trinh'
        ],
        rule: 'Chi tra loi cac cau hoi lien quan truc tiep den website, san pham, don hang va chinh sach cua shop. Neu cau hoi ngoai pham vi, nhe nhang tu choi va dua ve cac chu de co the ho tro tren website.'
    },
    storeInfo: {
        productCatalogSource: 'MySQL products table in clothing_store database',
        supportedThemes: [
            'ao thun', 'ao so mi', 'ao khoac', 'quan jean', 'quan short', 'dam vay', 'phu kien', 'do the thao'
        ],
        responseStyle: [
            'Tra loi tu nhien bang tieng Viet',
            'Noi ngan gon, ro rang, than thien',
            'Neu co san pham phu hop, goi y 3-4 lua chon tot nhat',
            'Neu khong chac, hoi them 1 cau de lam ro nhu cau',
            'Khong tu biet ve cac thong tin khong co trong du lieu shop'
        ]
    },
    faq: [],
    products: [],
    productKnowledgeTemplate: {
        name: 'Ten san pham',
        category: 'Danh muc',
        description: 'Mo ta ngan ve chat lieu, kieu dang, doi tuong phu hop',
        price: 0,
        tags: ['tu khoa 1', 'tu khoa 2'],
        style: 'casual / streetwear / basic / smart casual',
        material: 'cotton / denim / linen'
    }
};

const getChatbotKnowledgePath = () => path.resolve(
    __dirname,
    process.env.CHATBOT_KNOWLEDGE_PATH || './data/chatbot-knowledge.json'
);

const loadChatbotKnowledge = async () => {
    try {
        const raw = await fs.readFile(getChatbotKnowledgePath(), 'utf8');
        const parsed = JSON.parse(raw);

        return {
            ...defaultChatbotKnowledge,
            ...parsed,
            brand: { ...defaultChatbotKnowledge.brand, ...(parsed.brand || {}) },
            scope: { ...defaultChatbotKnowledge.scope, ...(parsed.scope || {}) },
            storeInfo: { ...defaultChatbotKnowledge.storeInfo, ...(parsed.storeInfo || {}) },
            products: Array.isArray(parsed.products) ? parsed.products : []
        };
    } catch (error) {
        console.warn('Khong the doc chatbot knowledge JSON, dung fallback mac dinh:', error.message);
        return defaultChatbotKnowledge;
    }
};

const saveChatbotKnowledge = async (knowledge) => {
    await fs.mkdir(path.dirname(getChatbotKnowledgePath()), { recursive: true });
    await fs.writeFile(getChatbotKnowledgePath(), JSON.stringify(knowledge, null, 2), 'utf8');
};

const normalizeKnowledgeProduct = (product) => {
    const searchableText = [
        product.name,
        product.description,
        product.category,
        product.tags,
        product.material,
        product.style
    ]
        .filter(Boolean)
        .join(' ')
        .trim();

    return {
        product_id: product.product_id ?? null,
        name: product.name || '',
        description: product.description || '',
        price: product.price != null ? Number(product.price) : null,
        stock_quantity: product.stock_quantity != null ? Number(product.stock_quantity) : null,
        category: product.category || '',
        url: product.url || null,
        tags: product.tags || [],
        material: product.material || '',
        style: product.style || '',
        searchableText
    };
};

const syncProductsKnowledgeFromDb = async () => {
    const [rows] = await pool.query(
        'SELECT product_id, name, description, price, stock_quantity, category, url FROM products ORDER BY product_id DESC'
    );

    const knowledge = await loadChatbotKnowledge();
    const nextKnowledge = {
        ...knowledge,
        products: rows.map(normalizeKnowledgeProduct),
        updatedAt: new Date().toISOString()
    };

    await saveChatbotKnowledge(nextKnowledge);
    return nextKnowledge;
};

const refreshKnowledgeAfterProductChange = async () => {
    try {
        await syncProductsKnowledgeFromDb();
    } catch (error) {
        console.warn('Khong the dong bo chatbot knowledge tu products:', error.message);
    }
};

const isWebsiteScopeQuestion = (message, knowledge) => {
    const tokens = new Set(tokenizeText(message));
    const allowedTokens = new Set();

    (knowledge?.scope?.allowedTopics || defaultChatbotKnowledge.scope.allowedTopics).forEach(item => {
        tokenizeText(item).forEach(token => allowedTokens.add(token));
    });

    for (const token of tokens) {
        if (allowedTokens.has(token)) {
            return true;
        }
    }

    return false;
};

const extractGeminiText = (data) => {
    const candidateText = data?.candidates?.[0]?.content?.parts
        ?.map(part => part?.text || '')
        .join('')
        .trim();

    return candidateText || '';
};

const generateGeminiReply = async ({ message, knowledge, matches }) => {
    const apiKey = process.env.GEMINI_API_KEY;

    if (!apiKey) {
        return null;
    }

    // Loại bỏ danh sách toàn bộ sản phẩm để tránh quá tải token (chỉ gửi các matches)
    const { products, ...knowledgeWithoutProducts } = knowledge;

    const model = process.env.GEMINI_MODEL || 'gemini-1.5-flash';
    const prompt = [
        `Ban la ${knowledgeWithoutProducts?.brand?.assistantName || 'tro ly'} cua website ${knowledgeWithoutProducts?.brand?.name || 'my-clothing-app'}.`,
        'Chi tra loi cac cau hoi lien quan den website, san pham, gia, size, chat lieu, phoi do, khuyen mai, don hang, thanh toan, giao hang, doi tra, ho tro, tai khoan va chinh sach cua shop.',
        'Neu cau hoi ngoai pham vi website, hay tu choi nhe nhang va huong nguoi dung quay lai cac chu de co the ho tro trong shop.',
        `Giong van: ${knowledgeWithoutProducts?.brand?.voice || 'Than thien, ngan gon, lich su, de hieu'}.`,
        'Du lieu tri thuc JSON cua website:',
        JSON.stringify(knowledgeWithoutProducts, null, 2),
        'Cac san pham lien quan da duoc xep hang:',
        JSON.stringify(matches, null, 2),
        `Cau hoi nguoi dung: ${message}`,
        'Yeu cau: Phân tích ngữ cảnh câu hỏi. Nếu là câu chào hỏi thông thường, hãy chào lại tự nhiên. Nếu hỏi về sản phẩm, hãy dựa vào JSON sản phẩm liên quan để trả lời. Trả lời bằng tiếng Việt tự nhiên, ngắn gọn. Nếu có sản phẩm phù hợp, gợi ý 3-4 lựa chọn tốt nhất.'
    ].join('\n\n');

    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({
            contents: [
                {
                    role: 'user',
                    parts: [{ text: prompt }]
                }
            ],
            generationConfig: {
                temperature: 0.7,
                topP: 0.95,
                maxOutputTokens: 512
            }
        })
    });

    const data = await response.json();

    if (!response.ok) {
        throw new Error(data?.error?.message || 'Gemini API call failed');
    }

    return extractGeminiText(data);
};

// Middleware xác thực JWT
const authenticateJWT = (requiredRole) => {
    return async (req, res, next) => {
        const authHeader = req.headers.authorization;

        if (!authHeader) {
            return res.status(401).json({ error: 'Không có token xác thực' });
        }

        const token = authHeader.split(' ')[1];

        try {
            const decoded = jwt.verify(token, process.env.JWT_SECRET);

            // Kiểm tra user có tồn tại trong DB không
            const [users] = await pool.query(
                'SELECT * FROM users WHERE user_id = ?',
                [decoded.userId]
            );

            if (users.length === 0) {
                return res.status(401).json({ error: 'Người dùng không tồn tại' });
            }

            const user = users[0];

            // Kiểm tra role nếu cần
            if (requiredRole && user.role !== requiredRole) {
                return res.status(403).json({ error: 'Không có quyền truy cập' });
            }

            req.user = user;
            next();
        } catch (err) {
            console.error('Lỗi xác thực JWT:', err);
            res.status(401).json({ error: 'Token không hợp lệ' });
        }
    };
};

// ================== API ĐĂNG KÝ ==================
app.post('/register', async (req, res) => {
    try {
        const { username, password, full_name, email, phone, address } = req.body;

        // Validate
        if (!username || !password || !full_name || !email) {
            return res.status(400).json({
                success: false,
                error: 'Vui lòng điền đầy đủ thông tin bắt buộc'
            });
        }

        // Kiểm tra username/email đã tồn tại
        const [existingUsers] = await pool.query(
            'SELECT * FROM users WHERE username = ? OR email = ?',
            [username, email]
        );

        if (existingUsers.length > 0) {
            return res.status(400).json({
                success: false,
                error: 'Username hoặc email đã tồn tại'
            });
        }

        // Mã hóa mật khẩu
        const hashedPassword = await bcrypt.hash(password, 10);

        // Tạo user mới
        const [result] = await pool.query(
            'INSERT INTO users SET ?',
            {
                username,
                password: hashedPassword,
                full_name,
                email,
                phone: phone || null,
                address: address || null,
                role: 'client'
            }
        );

        res.status(201).json({
            success: true,
            message: 'Đăng ký thành công!',
            userId: result.insertId
        });
    } catch (err) {
        console.error('Lỗi đăng ký:', err);
        res.status(500).json({
            success: false,
            error: 'Lỗi server khi đăng ký'
        });
    }
});

// ================== API ĐĂNG NHẬP ==================
app.post('/login', async (req, res) => {
    try {
        const { username, password } = req.body;

        // Validate
        if (!username || !password) {
            return res.status(400).json({
                success: false,
                error: 'Vui lòng nhập username và password'
            });
        }

        // Tìm user trong database
        const [users] = await pool.query(
            'SELECT * FROM users WHERE username = ?',
            [username]
        );

        if (users.length === 0) {
            return res.status(401).json({
                success: false,
                error: 'Username hoặc mật khẩu không đúng'
            });
        }

        const user = users[0];

        // So sánh mật khẩu
        const isPasswordValid = await bcrypt.compare(password, user.password);
        if (!isPasswordValid) {
            return res.status(401).json({
                success: false,
                error: 'Username hoặc mật khẩu không đúng'
            });
        }

        // Tạo JWT token
        const token = jwt.sign(
            {
                userId: user.user_id,
                username: user.username,
                role: user.role
            },
            process.env.JWT_SECRET,
            { expiresIn: process.env.JWT_EXPIRES_IN || '1d' }
        );

        // Trả về thông tin user (loại bỏ password)
        const userResponse = {
            userId: user.user_id,
            username: user.username,
            full_name: user.full_name,
            email: user.email,
            role: user.role,
            phone: user.phone,
            address: user.address
        };

        res.json({
            success: true,
            message: 'Đăng nhập thành công',
            token,
            user: userResponse
        });
    } catch (err) {
        console.error('Lỗi đăng nhập:', err);
        res.status(500).json({
            success: false,
            error: 'Lỗi server khi đăng nhập'
        });
    }
});

// ================== API LẤY THÔNG TIN USER ==================
app.get('/profile', authenticateJWT(), async (req, res) => {
    try {
        // User đã được xác thực bởi middleware
        const user = req.user;

        // Trả về thông tin user (loại bỏ password)
        const userResponse = {
            userId: user.user_id,
            username: user.username,
            full_name: user.full_name,
            email: user.email,
            role: user.role,
            phone: user.phone,
            address: user.address
        };

        res.json({
            success: true,
            user: userResponse
        });
    } catch (err) {
        console.error('Lỗi lấy thông tin user:', err);
        res.status(500).json({
            success: false,
            error: 'Lỗi server khi lấy thông tin user'
        });
    }
});

// ================== BẢO VỆ CÁC API VỚI PHÂN QUYỀN ==================

// API chỉ admin mới được truy cập
app.get('/admin/dashboard', authenticateJWT('admin'), (req, res) => {
    res.json({
        success: true,
        message: 'Chào mừng admin!'
    });
});

// API quản lý sản phẩm (chỉ admin)
app.post('/products', authenticateJWT('admin'), async (req, res) => {
    try {
        const { name, description, price, stock_quantity, category, url } = req.body;

        // Log toàn bộ request body để debug
        console.log('Request body:', req.body);

        // Validate
        if (!name || !price || !stock_quantity || !category) {
            console.log('Missing required fields:', { name, price, stock_quantity, category });
            return res.status(400).json({ 
                error: 'Vui lòng điền đầy đủ thông tin',
                details: {
                    name: !name,
                    price: !price,
                    stock_quantity: !stock_quantity,
                    category: !category
                }
            });
        }

        // Validate category
        const validCategories = ['dam_vay', 'quan_jean', 'quan_au', 'ao_so_mi', 'ao_khoac', 'ao_len', 'chan_vay', 'quan_short', 'ao_phong'];
        
        if (!validCategories.includes(category)) {
            console.log('Invalid category:', category);
            console.log('Valid categories:', validCategories);
            return res.status(400).json({ 
                error: 'Danh mục không hợp lệ',
                received: category,
                valid: validCategories
            });
        }

        // Validate price and stock_quantity
        if (isNaN(parseFloat(price)) || parseFloat(price) <= 0) {
            return res.status(400).json({ error: 'Giá sản phẩm không hợp lệ' });
        }

        if (isNaN(parseInt(stock_quantity)) || parseInt(stock_quantity) < 0) {
            return res.status(400).json({ error: 'Số lượng sản phẩm không hợp lệ' });
        }

        const [result] = await pool.query(
            'INSERT INTO products SET ?',
            {
                name,
                description,
                price: parseFloat(price),
                stock_quantity: parseInt(stock_quantity),
                category,
                url: url || null
            }
        );

        await refreshKnowledgeAfterProductChange();

        res.status(201).json({
            message: 'Sản phẩm đã được thêm!',
            productId: result.insertId
        });
    } catch (err) {
        console.error('Lỗi thêm sản phẩm:', err);
        res.status(500).json({ 
            error: 'Lỗi server khi thêm sản phẩm',
            details: err.message
        });
    }
});

app.put('/products/:id', authenticateJWT('admin'), async (req, res) => {
    try {
        const productId = req.params.id;
        const { name, description, price, stock_quantity, category } = req.body;

        // Validate
        if (!name || !price || !stock_quantity || !category) {
            return res.status(400).json({
                success: false,
                error: 'Vui lòng điền đầy đủ thông tin bắt buộc'
            });
        }

        const [result] = await pool.query(
            'UPDATE products SET ? WHERE product_id = ?',
            [{
                name,
                description: description || '',
                price: parseFloat(price),
                stock_quantity: parseInt(stock_quantity),
                category
            }, productId]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({
                success: false,
                error: 'Không tìm thấy sản phẩm'
            });
        }
        const [updatedRows] = await pool.query(
            'SELECT * FROM products WHERE product_id = ?',
            [productId]
        );

        await refreshKnowledgeAfterProductChange();

        res.json({
            success: true,
            message: 'Sản phẩm đã được cập nhật!',
            data: updatedRows[0]
        });
    } catch (err) {
        console.error('Lỗi cập nhật sản phẩm:', err);
        res.status(500).json({
            success: false,
            error: err.message || 'Lỗi server khi cập nhật sản phẩm'
        });
    }
});
app.delete('/products/:id', authenticateJWT('admin'), async (req, res) => {
    try {
        const productId = req.params.id;
        console.log('Attempting to delete product:', productId);

        // Check if product exists
        const [product] = await pool.query(
            'SELECT * FROM products WHERE product_id = ?',
            [productId]
        );

        if (product.length === 0) {
            console.log('Product not found:', productId);
            return res.status(404).json({ error: 'Không tìm thấy sản phẩm' });
        }

        // Check if product is referenced in order_details
        const [orderDetails] = await pool.query(
            'SELECT * FROM order_details WHERE product_id = ?',
            [productId]
        );

        if (orderDetails.length > 0) {
            console.log('Product is referenced in orders:', productId);
            return res.status(400).json({ 
                error: 'Không thể xóa sản phẩm vì đã có đơn hàng liên quan',
                details: 'Sản phẩm này đã được sử dụng trong các đơn hàng'
            });
        }

        // Delete the product
        const [result] = await pool.query(
            'DELETE FROM products WHERE product_id = ?',
            [productId]
        );

        console.log('Delete result:', result);

        if (result.affectedRows === 0) {
            console.log('No rows affected when deleting product:', productId);
            return res.status(404).json({ error: 'Không tìm thấy sản phẩm' });
        }

        await refreshKnowledgeAfterProductChange();

        res.status(200).json({
            message: 'Sản phẩm đã được xóa!',
            productId: parseInt(productId)
        });
    } catch (err) {
        console.error('Detailed error in delete product:', {
            message: err.message,
            stack: err.stack,
            code: err.code,
            sqlMessage: err.sqlMessage
        });
        res.status(500).json({ 
            error: 'Lỗi server khi xóa sản phẩm',
            details: err.message
        });
    }
});

// API giỏ hàng
app.get('/cart', async (req, res) => {
    try {
        const authHeader = req.headers.authorization;
        let userId = null;

        if (authHeader) {
            const token = authHeader.split(' ')[1];
            try {
                const decoded = jwt.verify(token, process.env.JWT_SECRET || 'your-secret-key');
                userId = decoded.userId;
            } catch (err) {
                console.log('Invalid token, proceeding as guest');
            }
        }

        if (userId) {
            // Get cart for authenticated user
            const [cartItems] = await pool.query(`
                SELECT c.*, p.name, p.price, p.url 
                FROM cart c
                JOIN products p ON c.product_id = p.product_id
                WHERE c.user_id = ?
            `, [userId]);

            res.json({
                success: true,
                items: cartItems
            });
        } else {
            // Return empty cart for guest
            res.json({
                success: true,
                items: []
            });
        }
    } catch (err) {
        console.error('Lỗi lấy giỏ hàng:', err);
        res.status(500).json({
            success: false,
            error: 'Lỗi server khi lấy giỏ hàng'
        });
    }
});

// API xóa toàn bộ giỏ hàng
app.delete('/cart/clear', authenticateJWT('client'), async (req, res) => {
    try {
        const userId = req.user.user_id;
        console.log('Clearing cart for user:', userId);

        const [result] = await pool.query(
            'DELETE FROM cart WHERE user_id = ?',
            [userId]
        );

        console.log('Cart cleared, deleted rows:', result.affectedRows);

        res.json({
            success: true,
            message: 'Đã xóa toàn bộ giỏ hàng',
            deletedCount: result.affectedRows
        });
    } catch (err) {
        console.error('Lỗi xóa giỏ hàng:', err);
        res.status(500).json({
            success: false,
            error: 'Lỗi server khi xóa giỏ hàng'
        });
    }
});

// API lưu giỏ hàng
app.post('/cart', authenticateJWT('client'), async (req, res) => {
    try {
        const userId = req.user.user_id;
        const { items } = req.body;

        if (!items || !Array.isArray(items)) {
            return res.status(400).json({
                success: false,
                error: 'Dữ liệu giỏ hàng không hợp lệ'
            });
        }

        // Bắt đầu transaction
        const connection = await pool.getConnection();
        await connection.beginTransaction();

        try {
            // Xóa giỏ hàng cũ
            await connection.query('DELETE FROM cart WHERE user_id = ?', [userId]);

            // Thêm các sản phẩm mới vào giỏ hàng
            for (const item of items) {
                await connection.query(
                    'INSERT INTO cart (user_id, product_id, quantity) VALUES (?, ?, ?)',
                    [userId, item.product_id, item.quantity]
                );
            }

            await connection.commit();
            res.json({
                success: true,
                message: 'Đã lưu giỏ hàng thành công'
            });
        } catch (err) {
            await connection.rollback();
            throw err;
        } finally {
            connection.release();
        }
    } catch (err) {
        console.error('Lỗi lưu giỏ hàng:', err);
        res.status(500).json({
            success: false,
            error: 'Lỗi server khi lưu giỏ hàng'
        });
    }
});

// API xóa sản phẩm khỏi giỏ hàng
app.delete('/cart/:productId', authenticateJWT('client'), async (req, res) => {
    try {
        const userId = req.user.user_id;
        const productId = req.params.productId;

        const [result] = await pool.query(
            'DELETE FROM cart WHERE user_id = ? AND product_id = ?',
            [userId, productId]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({
                success: false,
                error: 'Không tìm thấy sản phẩm trong giỏ hàng'
            });
        }

        res.json({
            success: true,
            message: 'Đã xóa sản phẩm khỏi giỏ hàng'
        });
    } catch (err) {
        console.error('Lỗi xóa sản phẩm khỏi giỏ hàng:', err);
        res.status(500).json({
            success: false,
            error: 'Lỗi server khi xóa sản phẩm khỏi giỏ hàng'
        });
    }
});

// API xóa nhiều sản phẩm khỏi giỏ hàng
app.post('/cart/remove-items', authenticateJWT('client'), async (req, res) => {
    try {
        const userId = req.user.user_id;
        const { productIds } = req.body;

        if (!productIds || !Array.isArray(productIds)) {
            return res.status(400).json({
                success: false,
                error: 'Dữ liệu không hợp lệ'
            });
        }

        const [result] = await pool.query(
            'DELETE FROM cart WHERE user_id = ? AND product_id IN (?)',
            [userId, productIds]
        );

        res.json({
            success: true,
            message: 'Đã xóa sản phẩm khỏi giỏ hàng',
            deletedCount: result.affectedRows
        });
    } catch (err) {
        console.error('Lỗi xóa sản phẩm khỏi giỏ hàng:', err);
        res.status(500).json({
            success: false,
            error: 'Lỗi server khi xóa sản phẩm khỏi giỏ hàng'
        });
    }
});

// API xem sản phẩm (ai cũng xem được)
app.get('/products', async (req, res) => {
    try {
        const { search, category, sort = 'default', page = 1, pageSize = 10 } = req.query;
        const offset = (page - 1) * pageSize;

        let query = 'SELECT * FROM products';
        let params = [];
        let conditions = [];

        if (search) {
            conditions.push('(name LIKE ? OR description LIKE ?)');
            params.push(`%${search}%`, `%${search}%`);
        }

        if (category) {
            conditions.push('category = ?');
            params.push(category);
        }

        if (conditions.length > 0) {
            query += ' WHERE ' + conditions.join(' AND ');
        }

        // Thêm sắp xếp theo giá
        if (sort === 'price_asc') {
            query += ' ORDER BY price ASC';
        } else if (sort === 'price_desc') {
            query += ' ORDER BY price DESC';
        }

        query += ' LIMIT ? OFFSET ?';
        params.push(parseInt(pageSize), offset);

        const [products] = await pool.query(query, params);

        // Lấy tổng số sản phẩm
        let countQuery = 'SELECT COUNT(*) as total FROM products';
        if (conditions.length > 0) {
            countQuery += ' WHERE ' + conditions.join(' AND ');
        }
        const [[{ total }]] = await pool.query(countQuery, params.slice(0, -2));

        res.json({
            data: products,
            pagination: {
                total,
                page: parseInt(page),
                pageSize: parseInt(pageSize)
            }
        });
    } catch (err) {
        console.error('Lỗi truy vấn:', err);
        res.status(500).json({ error: 'Lỗi server' });
    }
});
app.get('/products/:id(\\d+)', async (req, res) => {
    try {
        const productId = req.params.id;

        const [rows] = await pool.query(
            'SELECT * FROM products WHERE product_id = ?',
            [productId]
        );

        if (rows.length === 0) {
            return res.status(404).json({ error: 'Không tìm thấy sản phẩm' });
        }

        res.json(rows[0]);
    } catch (err) {
        console.error('Lỗi truy vấn chi tiết sản phẩm:', err);
        res.status(500).json({ error: 'Lỗi server' });
    }
});

app.get('/products/recommendations', async (req, res) => {
    try {
        const { categories, excludeIds, limit = 8 } = req.query;

        const categoryList = typeof categories === 'string' && categories.trim()
            ? categories.split(',').map(item => item.trim()).filter(Boolean)
            : [];

        const excludeList = typeof excludeIds === 'string' && excludeIds.trim()
            ? excludeIds
                .split(',')
                .map(item => parseInt(item, 10))
                .filter(item => Number.isInteger(item))
            : [];

        let query = 'SELECT * FROM products';
        const conditions = [];
        const params = [];

        if (categoryList.length > 0) {
            conditions.push(`category IN (${categoryList.map(() => '?').join(', ')})`);
            params.push(...categoryList);
        }

        if (excludeList.length > 0) {
            conditions.push(`product_id NOT IN (${excludeList.map(() => '?').join(', ')})`);
            params.push(...excludeList);
        }

        if (conditions.length > 0) {
            query += ' WHERE ' + conditions.join(' AND ');
        }

        query += ' ORDER BY product_id DESC LIMIT ?';
        params.push(Math.min(Math.max(parseInt(limit, 10) || 8, 1), 12));

        const [rows] = await pool.query(query, params);

        res.json({
            success: true,
            items: rows
        });
    } catch (err) {
        console.error('Error fetching product recommendations:', err);
        res.status(500).json({
            success: false,
            error: 'Failed to fetch product recommendations',
            details: err.message
        });
    }
});

app.post('/api/chat', async (req, res) => {
    try {
        const { message, products } = req.body || {};
        const knowledge = await loadChatbotKnowledge();

        if (!message || typeof message !== 'string' || !message.trim()) {
            return res.status(400).json({
                success: false,
                error: 'Vui lòng nhập nội dung cần tư vấn.'
            });
        }

        if (!isWebsiteScopeQuestion(message, knowledge)) {
            return res.json({
                success: true,
                reply: 'Mình chỉ hỗ trợ các câu hỏi liên quan đến website và sản phẩm của shop như sản phẩm, giá, size, chất liệu, khuyến mãi, đơn hàng, thanh toán, giao hàng hoặc đổi trả. Bạn có thể hỏi trực tiếp về một sản phẩm hoặc nhu cầu mua sắm nhé.',
                scopeLimited: true,
                matches: []
            });
        }

        let catalog = [];
        const maxContextProducts = Math.min(
            Math.max(parseInt(process.env.CHATBOT_MAX_CONTEXT_PRODUCTS, 10) || 4, 1),
            8
        );

        if (Array.isArray(knowledge.products) && knowledge.products.length > 0) {
            catalog = knowledge.products.map(item => buildProductProfile(item));
        } else if (Array.isArray(products) && products.length > 0) {
            catalog = products.map(item => buildProductProfile({
                product_id: item.product_id || item.id || null,
                name: item.name || item.title || '',
                description: item.description || '',
                price: item.price,
                category: item.category || '',
                tags: item.tags || '',
                material: item.material || '',
                style: item.style || ''
            }));
        } else {
            const [rows] = await pool.query(
                'SELECT product_id, name, description, price, category, url, stock_quantity FROM products ORDER BY product_id DESC LIMIT 200'
            );

            catalog = rows.map(item => buildProductProfile(item));
        }

        const queryVector = buildVector(message);
        const rankedItems = catalog
            .map(item => ({
                ...item,
                score: cosineSimilarity(queryVector, item.vector)
            }))
            .sort((left, right) => right.score - left.score);

        const bestMatches = rankedItems
            .filter(item => item.score >= 0.08)
            .slice(0, maxContextProducts)
            .map(({ vector, searchableText, score, ...item }) => item);

        let geminiReply = null;

        try {
            geminiReply = await generateGeminiReply({
                message: message.trim(),
                knowledge,
                matches: bestMatches
            });
        } catch (geminiError) {
            console.warn('Gemini khong san sang, dung fallback local:', geminiError.message);
        }

        const reply = geminiReply || formatProductReply(bestMatches);

        res.json({
            success: true,
            reply,
            matches: bestMatches,
            knowledgeSource: getChatbotKnowledgePath()
        });
    } catch (err) {
        console.error('Lỗi xử lý chatbot:', err);
        res.status(500).json({
            success: false,
            error: 'Chatbot hiện chưa phản hồi được. Bạn vui lòng thử lại sau nhé.'
        });
    }
});
// API THỐNG KÊ DOANH THU (TURNOVER)
app.get('/turnover', authenticateJWT('admin'), async (req, res) => {
    try {
        console.log('Fetching turnover data...');
        
        // Query to get monthly turnover data from payments table
        const query = `
            WITH monthly_totals AS (
                SELECT 
                    DATE_FORMAT(p.payment_date, '%Y-%m') AS month,
                    COALESCE(SUM(p.amount), 0) AS amount,
                    COUNT(DISTINCT o.order_id) AS order_count
                FROM payments p
                JOIN orders o ON p.order_id = o.order_id
                WHERE p.payment_status = 'completed'
                GROUP BY DATE_FORMAT(p.payment_date, '%Y-%m')
            ),
            turnover_with_changes AS (
                SELECT 
                    month,
                    amount,
                    order_count,
                    LAG(amount) OVER (ORDER BY month) as prev_amount
                FROM monthly_totals
            )
            SELECT 
                month,
                amount,
                order_count,
                CASE 
                    WHEN prev_amount IS NULL OR prev_amount = 0 THEN 0
                    ELSE ROUND(((amount - prev_amount) / prev_amount * 100), 2)
                END as \`change\`
            FROM turnover_with_changes
            ORDER BY month DESC
            LIMIT 12
        `;

        console.log('Executing turnover query:', query);
        
        const [rows] = await pool.query(query);
        console.log('Raw turnover data:', rows);

        if (!rows || rows.length === 0) {
            console.log('No turnover data found');
            return res.json([]);
        }

        // Format data for frontend
        const formattedData = rows.map(row => {
            // Ensure all numeric values are properly converted
            const amount = Number(row.amount) || 0;
            const change = Number(row.change) || 0;
            const orderCount = Number(row.order_count) || 0;
            
            return {
                id: row.month,
                date: row.month,
                amount: amount,
                current: amount,
                status: 'Completed',
                name: new Date(row.month + '-01').toLocaleDateString('en-US', { month: 'long', year: 'numeric' }),
                orderCount: orderCount,
                change: change
            };
        });

        console.log('Formatted turnover data:', formattedData);
        res.json(formattedData);
    } catch (err) {
        console.error('Detailed error in turnover endpoint:', {
            message: err.message,
            stack: err.stack,
            code: err.code,
            sqlMessage: err.sqlMessage
        });
        res.status(500).json({ 
            error: 'Lỗi server khi lấy dữ liệu turnover',
            details: err.message
        });
    }
});

// API lấy dữ liệu lợi nhuận
app.get('/profit', authenticateJWT('admin'), async (req, res) => {
    try {
        console.log('Fetching profit data...');
        
        // Query để lấy dữ liệu lợi nhuận theo tháng
        const [profitData] = await pool.query(`
            SELECT 
                DATE_FORMAT(p.payment_date, '%Y-%m') as month,
                SUM(p.amount) as total_revenue,
                SUM(p.amount * 0.2) as profit_amount,
                COUNT(DISTINCT o.order_id) as order_count,
                LAG(SUM(p.amount * 0.2)) OVER (ORDER BY DATE_FORMAT(p.payment_date, '%Y-%m')) as prev_month_profit
            FROM payments p
            JOIN orders o ON p.order_id = o.order_id
            WHERE p.payment_status = 'completed'
            GROUP BY DATE_FORMAT(p.payment_date, '%Y-%m')
            ORDER BY month DESC
        `);

        console.log('Raw profit data:', profitData);

        // Xử lý dữ liệu để tính phần trăm thay đổi
        const processedData = profitData.map((item, index) => {
            const change = item.prev_month_profit 
                ? ((item.profit_amount - item.prev_month_profit) / item.prev_month_profit * 100).toFixed(2)
                : 0;

            return {
                id: index + 1,
                date: item.month,
                amount: item.profit_amount,
                current: item.profit_amount,
                status: 'Completed',
                name: new Date(item.month + '-01').toLocaleDateString('en-US', { month: 'long', year: 'numeric' }),
                orderCount: item.order_count,
                change: parseFloat(change),
                totalRevenue: item.total_revenue
            };
        });

        console.log('Processed profit data:', processedData);
        res.json(processedData);
    } catch (error) {
        console.error('Error fetching profit data:', error);
        res.status(500).json({ error: 'Failed to fetch profit data' });
    }
});

// API THỐNG KÊ KHÁCH HÀNG (CUSTOMERS)
app.get('/customers', authenticateJWT('admin'), async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT 
        u.user_id,
        u.username,
        u.full_name,
        u.email,
        u.created_at,
        CASE 
          WHEN DATEDIFF(NOW(), u.created_at) <= 30 THEN 'New'
          ELSE 'Existing'
        END AS status
      FROM users u
      WHERE u.role = 'client'
      ORDER BY u.created_at DESC
    `);

    res.json({
      success: true,
      customers: rows
    });
  } catch (err) {
    console.error('Lỗi lấy dữ liệu khách hàng:', err);
    res.status(500).json({ error: 'Lỗi server khi lấy dữ liệu khách hàng' });
  }
});

// API THỐNG KÊ TOP SẢN PHẨM BÁN CHẠY THEO THÁNG
app.get('/best-sellers', async (req, res) => {
    try {
        const { month } = req.query;
        const targetMonth = month && /^\d{4}-\d{2}$/.test(month)
            ? month
            : new Date().toISOString().slice(0, 7);

        const [rows] = await pool.query(
            `
                SELECT
                    p.product_id,
                    p.name,
                    p.description,
                    p.price,
                    p.url,
                    p.category,
                    SUM(od.quantity) AS total_quantity,
                    SUM(od.quantity * od.price) AS total_revenue,
                    COUNT(DISTINCT o.order_id) AS total_orders
                FROM order_details od
                JOIN orders o ON od.order_id = o.order_id
                JOIN products p ON od.product_id = p.product_id
                LEFT JOIN payments py ON py.order_id = o.order_id AND py.payment_status = 'completed'
                WHERE DATE_FORMAT(COALESCE(py.payment_date, o.order_date), '%Y-%m') = ?
                GROUP BY p.product_id, p.name, p.description, p.price, p.url, p.category
                ORDER BY total_revenue DESC, total_quantity DESC, p.name ASC
                LIMIT 5
            `,
            [targetMonth]
        );

        const [monthSummary] = await pool.query(
            `
                SELECT
                    COALESCE(SUM(od.quantity * od.price), 0) AS month_revenue,
                    COALESCE(SUM(od.quantity), 0) AS month_quantity,
                    COUNT(DISTINCT o.order_id) AS month_orders
                FROM order_details od
                JOIN orders o ON od.order_id = o.order_id
                LEFT JOIN payments py ON py.order_id = o.order_id AND py.payment_status = 'completed'
                WHERE DATE_FORMAT(COALESCE(py.payment_date, o.order_date), '%Y-%m') = ?
            `,
            [targetMonth]
        );

        res.json({
            success: true,
            month: targetMonth,
            summary: {
                revenue: Number(monthSummary[0]?.month_revenue) || 0,
                quantity: Number(monthSummary[0]?.month_quantity) || 0,
                orders: Number(monthSummary[0]?.month_orders) || 0,
            },
            items: rows.map((row, index) => ({
                rank: index + 1,
                product_id: row.product_id,
                name: row.name,
                description: row.description,
                price: Number(row.price) || 0,
                url: row.url,
                category: row.category,
                totalQuantity: Number(row.total_quantity) || 0,
                totalRevenue: Number(row.total_revenue) || 0,
                totalOrders: Number(row.total_orders) || 0,
            }))
        });
    } catch (err) {
        console.error('Error fetching best seller data:', err);
        res.status(500).json({
            success: false,
            error: 'Failed to fetch best seller data',
            details: err.message
        });
    }
});

// Hàm gửi hóa đơn qua EmailJS
async function sendInvoiceEmail({ email, order_id, orders, cost, website_link }) {
    try {
        console.log('Preparing to send invoice email to:', email);
        console.log('Order details:', { order_id, orders, cost });

        const formatVND = (amount) => {
            return new Intl.NumberFormat('vi-VN', {
                style: 'decimal',
                minimumFractionDigits: 0,
                maximumFractionDigits: 0
            }).format(amount) + '₫';
        };

        // Get customer name from the database
        const [users] = await pool.query(
            'SELECT full_name FROM users WHERE email = ?',
            [email]
        );
        const customer_name = users[0]?.full_name || 'Khách hàng';

        const templateParams = {
            email,
            order_id,
            customer_name,
            orders: orders.map(item => ({
                name: item.name || 'Unknown Product',
                units: item.units || 0,
                price: formatVND(item.price)
            })),
            cost: {
                shipping: formatVND(cost.shipping || 0),
                tax: formatVND(cost.tax || 0),
                total: formatVND(cost.total)
            }
        };

        console.log('Sending email with template params:', templateParams);

        const response = await fetch('https://api.emailjs.com/api/v1.0/email/send', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'origin': 'http://localhost:8080'
            },
            body: JSON.stringify({
                service_id: 'service_od6l0nu',
                template_id: 'template_baqdk8g',
                user_id: 'eFaqcexOZJb9-dlax',
                template_params: templateParams
            })
        });

        const responseText = await response.text();
        console.log('EmailJS response:', responseText);

        if (responseText.trim() !== 'OK') {
            throw new Error('EmailJS gửi hóa đơn thất bại: ' + responseText);
        }

        console.log('Invoice email sent successfully');
    } catch (error) {
        console.error('Error sending invoice email:', error);
        throw error;
    }
}

// API tạo đơn hàng mới
app.post('/orders', authenticateJWT(), async (req, res) => {
    try {
        const { user_id, total_amount, shipping_address, order_details, payment } = req.body;

        console.log('Received order data:', req.body);

        // Validate
        if (!user_id || !total_amount || !shipping_address || !order_details || !payment) {
            console.log('Validation failed:', { user_id, total_amount, shipping_address, order_details, payment });
            return res.status(400).json({
                success: false,
                error: 'Vui lòng điền đầy đủ thông tin đơn hàng'
            });
        }

        // Kiểm tra quyền truy cập
        if (req.user.role !== 'admin' && req.user.user_id !== parseInt(user_id)) {
            console.log('Access denied: User role:', req.user.role, 'User ID:', req.user.user_id);
            return res.status(403).json({ error: 'Không có quyền truy cập' });
        }

        // Bắt đầu transaction
        const connection = await pool.getConnection();
        await connection.beginTransaction();

        try {
            console.log('Creating order with data:', {
                user_id,
                total_amount,
                shipping_address
            });

            // 1. Tạo đơn hàng mới
            const [orderResult] = await connection.query(
                'INSERT INTO orders SET ?',
                {
                    user_id,
                    total_amount,
                    status: 'pending',
                    shipping_address
                }
            );

            const orderId = orderResult.insertId;
            console.log('Order created with ID:', orderId);

            // 2. Thêm chi tiết đơn hàng
            console.log('Adding order details:', order_details);
            for (const detail of order_details) {
                console.log('Processing detail:', detail);
                await connection.query(
                    'INSERT INTO order_details SET ?',
                    {
                        order_id: orderId,
                        product_id: detail.product_id,
                        quantity: detail.quantity,
                        price: detail.price
                    }
                );
            }

            // 3. Thêm thông tin thanh toán
            console.log('Adding payment info:', payment);
            // Xử lý phương thức thanh toán
            const paymentMethod = payment.payment_method === 'bank_transfer' ? 'bank_transfer' : 'cash';
            const paymentStatus = paymentMethod === 'bank_transfer' ? 'completed' : 'pending';
            
            await connection.query(
                'INSERT INTO payments SET ?',
                {
                    order_id: orderId,
                    amount: payment.amount,
                    payment_method: paymentMethod,
                    payment_status: paymentStatus,
                    transaction_id: paymentMethod === 'bank_transfer' ? payment.transaction_id : null
                }
            );

            // Sau khi lưu thành công:
            // Lấy email user
            let userEmail = null;
            if (req.user && req.user.email) {
                userEmail = req.user.email;
            } else {
                // Nếu chưa có, lấy từ DB
                const [users] = await pool.query('SELECT email FROM users WHERE user_id = ?', [user_id]);
                if (users.length > 0) userEmail = users[0].email;
            }

            // Lấy thông tin chi tiết sản phẩm cho email
            const orderDetailsWithProducts = await Promise.all(order_details.map(async (detail) => {
                const [products] = await pool.query(
                    'SELECT name, price FROM products WHERE product_id = ?',
                    [detail.product_id]
                );
                return {
                    ...detail,
                    name: products[0]?.name || 'Unknown Product',
                    price: products[0]?.price || detail.price,
                    units: detail.quantity
                };
            }));

            // Gửi hóa đơn qua email
            if (userEmail) {
                try {
                    await sendInvoiceEmail({
                        email: userEmail,
                        order_id: orderId,
                        orders: orderDetailsWithProducts.map(item => ({
                            name: item.name,
                            units: item.units,
                            price: item.price
                        })),
                        cost: {
                            shipping: 0,
                            tax: 0,
                            total: total_amount
                        }
                    });
                    console.log('Invoice email sent successfully to:', userEmail);
                } catch (emailErr) {
                    console.error('Lỗi gửi hóa đơn EmailJS:', emailErr);
                    // Không throw để không ảnh hưởng tới việc trả về đơn hàng
                }
            } else {
                console.warn('Could not send invoice email: No user email found');
            }

            // Commit transaction
            await connection.commit();
            console.log('Transaction committed successfully');

            res.status(201).json({
                success: true,
                message: 'Đơn hàng đã được tạo và hóa đơn đã gửi về email!',
                orderId
            });
        } catch (err) {
            // Rollback nếu có lỗi
            await connection.rollback();
            console.error('Transaction error:', err);
            console.error('Error stack:', err.stack);
            throw err;
        } finally {
            connection.release();
        }
    } catch (err) {
        console.error('Lỗi tạo đơn hàng:', err);
        console.error('Error stack:', err.stack);
        res.status(500).json({
            success: false,
            error: err.message || 'Lỗi server khi tạo đơn hàng'
        });
    }
});

// API lấy danh sách đơn hàng của user
app.get('/orders/user/:userId', authenticateJWT(), async (req, res) => {
    try {
        const userId = req.params.userId;
        console.log('Fetching orders for user:', userId);
        console.log('Current user:', req.user);

        // Kiểm tra quyền truy cập
        if (req.user.role !== 'admin' && req.user.user_id !== parseInt(userId)) {
            console.log('Access denied: User role:', req.user.role, 'User ID:', req.user.user_id);
            return res.status(403).json({ error: 'Không có quyền truy cập' });
        }

        // Lấy danh sách đơn hàng của user
        const [orders] = await pool.query(`
            SELECT o.*, p.payment_status, p.payment_method
            FROM orders o
            LEFT JOIN payments p ON o.order_id = p.order_id
            WHERE o.user_id = ?
            ORDER BY o.order_date DESC
        `, [userId]);

        console.log('Found orders:', orders);

        // Lấy chi tiết sản phẩm cho mỗi đơn hàng
        for (let order of orders) {
            const [details] = await pool.query(`
                SELECT od.*, p.name, p.url
                FROM order_details od
                JOIN products p ON od.product_id = p.product_id
                WHERE od.order_id = ?
            `, [order.order_id]);
            order.details = details;
        }

        res.json(orders);
    } catch (err) {
        console.error('Lỗi lấy danh sách đơn hàng:', err);
        res.status(500).json({ error: 'Lỗi server khi lấy danh sách đơn hàng' });
    }
});

// API lấy chi tiết đơn hàng
app.get('/orders/:orderId/details', authenticateJWT(), async (req, res) => {
    try {
        const orderId = req.params.orderId;
        console.log('Fetching details for order:', orderId);

        // Kiểm tra quyền truy cập
        const [order] = await pool.query('SELECT user_id FROM orders WHERE order_id = ?', [orderId]);
        if (order.length === 0) {
            console.log('Order not found:', orderId);
            return res.status(404).json({ error: 'Không tìm thấy đơn hàng' });
        }

        if (req.user.role !== 'admin' && req.user.user_id !== order[0].user_id) {
            console.log('Access denied: User role:', req.user.role, 'User ID:', req.user.user_id);
            return res.status(403).json({ error: 'Không có quyền truy cập' });
        }

        // Lấy chi tiết đơn hàng với thông tin thanh toán
        const [orderDetails] = await pool.query(`
            SELECT 
                od.*,
                p.name,
                p.url,
                py.payment_method,
                py.payment_status,
                py.transaction_id
            FROM order_details od
            JOIN products p ON od.product_id = p.product_id
            LEFT JOIN payments py ON od.order_id = py.order_id
            WHERE od.order_id = ?
        `, [orderId]);

        console.log('Found order details:', orderDetails);
        res.json(orderDetails);
    } catch (err) {
        console.error('Lỗi lấy chi tiết đơn hàng:', err);
        res.status(500).json({ error: 'Lỗi server khi lấy chi tiết đơn hàng' });
    }
});

// API lấy danh sách đơn hàng cho admin
app.get('/admin/orders', authenticateJWT('admin'), async (req, res) => {
    try {
        console.log('Fetching all orders for admin');
        
        // Lấy danh sách đơn hàng với thông tin người dùng
        const [orders] = await pool.query(`
            SELECT DISTINCT 
                o.order_id,
                o.user_id,
                o.total_amount,
                o.status,
                o.order_date,
                o.shipping_address,
                u.username,
                p.payment_status,
                p.payment_method
            FROM orders o
            JOIN users u ON o.user_id = u.user_id
            LEFT JOIN payments p ON o.order_id = p.order_id
            ORDER BY o.order_date DESC
        `);

        console.log('Found orders:', orders);

        // Lấy chi tiết sản phẩm cho mỗi đơn hàng
        for (let order of orders) {
            const [details] = await pool.query(`
                SELECT DISTINCT
                    od.order_detail_id,
                    od.product_id,
                    od.quantity,
                    od.price,
                    p.name,
                    p.url
                FROM order_details od
                JOIN products p ON od.product_id = p.product_id
                WHERE od.order_id = ?
            `, [order.order_id]);
            order.details = details;
        }

        res.json(orders);
    } catch (err) {
        console.error('Lỗi lấy danh sách đơn hàng:', err);
        res.status(500).json({ error: 'Lỗi server khi lấy danh sách đơn hàng' });
    }
});

// API cập nhật trạng thái đơn hàng
app.put('/admin/orders/:orderId/status', authenticateJWT('admin'), async (req, res) => {
    try {
        const orderId = req.params.orderId;
        const { status } = req.body;

        console.log('Updating order status:', { orderId, status });

        // Validate status
        const validStatuses = ['pending', 'processing', 'shipped', 'delivered', 'cancelled'];
        if (!validStatuses.includes(status)) {
            return res.status(400).json({ error: 'Trạng thái không hợp lệ' });
        }

        // Bắt đầu transaction
        const connection = await pool.getConnection();
        await connection.beginTransaction();

        try {
            // Lấy thông tin đơn hàng hiện tại
            const [currentOrder] = await connection.query(
                'SELECT * FROM orders WHERE order_id = ?',
                [orderId]
            );

            if (currentOrder.length === 0) {
                await connection.rollback();
                return res.status(404).json({ error: 'Không tìm thấy đơn hàng' });
            }

            // Cập nhật trạng thái đơn hàng
            const [result] = await connection.query(
                'UPDATE orders SET status = ? WHERE order_id = ?',
                [status, orderId]
            );

            // Nếu đơn hàng được giao thành công, cập nhật trạng thái thanh toán
            if (status === 'delivered') {
                // Cập nhật trạng thái thanh toán thành completed
                await connection.query(
                    'UPDATE payments SET payment_status = ?, payment_date = CURRENT_TIMESTAMP WHERE order_id = ?',
                    ['completed', orderId]
                );

                // Log để debug
                console.log('Updated payment status to completed for order:', orderId);
            }

            // Commit transaction
            await connection.commit();

            // Lấy thông tin đơn hàng sau khi cập nhật
            const [updatedOrder] = await connection.query(`
                SELECT o.*, u.username, p.payment_status, p.payment_method, p.payment_date
                FROM orders o
                JOIN users u ON o.user_id = u.user_id
                LEFT JOIN payments p ON o.order_id = p.order_id
                WHERE o.order_id = ?
            `, [orderId]);

            console.log('Order updated:', updatedOrder[0]);

            res.json({
                success: true,
                message: 'Cập nhật trạng thái đơn hàng thành công',
                order: updatedOrder[0]
            });
        } catch (err) {
            await connection.rollback();
            throw err;
        } finally {
            connection.release();
        }
    } catch (err) {
        console.error('Lỗi cập nhật trạng thái đơn hàng:', err);
        res.status(500).json({ 
            error: 'Lỗi server khi cập nhật trạng thái đơn hàng',
            details: err.message 
        });
    }
});

// API endpoint to get payment data
app.get('/payments', authenticateJWT('admin'), async (req, res) => {
  try {
    console.log('Fetching payment data...');
    
    // Query to get payment data with order information
    const [rows] = await pool.query(`
      SELECT 
        p.payment_id,
        p.order_id,
        p.amount,
        p.payment_method,
        p.payment_status,
        p.transaction_id,
        p.payment_date,
        o.order_date,
        o.status as order_status,
        o.total_amount as order_total,
        u.full_name as customer_name
      FROM payments p
      JOIN orders o ON p.order_id = o.order_id
      JOIN users u ON o.user_id = u.user_id
      ORDER BY p.payment_date DESC
    `);

    console.log('Payment data fetched:', rows);

    // Format the data for frontend
    const formattedData = rows.map(row => ({
      id: row.payment_id,
      orderId: row.order_id,
      amount: parseFloat(row.amount),
      paymentMethod: row.payment_method,
      paymentStatus: row.payment_status,
      transactionId: row.transaction_id,
      paymentDate: row.payment_date,
      orderDate: row.order_date,
      orderStatus: row.order_status,
      orderTotal: parseFloat(row.order_total),
      customerName: row.customer_name
    }));

    res.json({
      success: true,
      payments: formattedData
    });
  } catch (err) {
    console.error('Error fetching payment data:', err);
    res.status(500).json({ 
      success: false, 
      error: 'Failed to fetch payment data' 
    });
  }
});

// ================== API ĐĂNG NHẬP GOOGLE ==================
app.post('/auth/google', async (req, res) => {
    try {
        console.log('Received Google login request');
        const { credential } = req.body;
        
        if (!credential) {
            console.log('No credential provided');
            return res.status(400).json({
                success: false,
                error: 'Không có thông tin xác thực Google'
            });
        }

        console.log('Verifying Google token...');
        
        try {
            // Verify Google token
            const ticket = await googleClient.verifyIdToken({
                idToken: credential,
                audience: "175627284623-pl3oarbc99djsl3erhs5a11kfn8tk2qs.apps.googleusercontent.com"
            });

            console.log('Token verified, getting payload...');
            const payload = ticket.getPayload();
            console.log('Payload:', payload);
            const { email, name, picture } = payload;

            console.log('Checking if user exists...');
            // Check if user exists
            const [users] = await pool.query(
                'SELECT * FROM users WHERE email = ?',
                [email]
            );

            let user;
            if (users.length === 0) {
                console.log('Creating new user...');
                // Generate username from email
                const username = email.split('@')[0];
                
                // Generate a random password
                const randomPassword = Math.random().toString(36).slice(-8);
                const hashedPassword = await bcrypt.hash(randomPassword, 10);
                
                // Create new user if doesn't exist
                const [result] = await pool.query(
                    'INSERT INTO users (username, email, password, full_name, role) VALUES (?, ?, ?, ?, ?)',
                    [username, email, hashedPassword, name, 'client']
                );
                
                user = {
                    userId: result.insertId,
                    username,
                    email,
                    full_name: name,
                    role: 'client'
                };
            } else {
                console.log('User exists, getting user data...');
                user = {
                    userId: users[0].user_id,
                    username: users[0].username,
                    email: users[0].email,
                    full_name: users[0].full_name,
                    role: users[0].role
                };
            }

            console.log('Creating JWT token...');
            // Create JWT token
            const token = jwt.sign(
                {
                    userId: user.userId,
                    username: user.username,
                    email: user.email,
                    role: user.role
                },
                process.env.JWT_SECRET || 'your-secret-key',
                { expiresIn: process.env.JWT_EXPIRES_IN || '1d' }
            );

            console.log('Login successful, sending response...');
            res.json({
                success: true,
                message: 'Đăng nhập thành công',
                token,
                user
            });
        } catch (verifyError) {
            console.error('Error verifying Google token:', verifyError);
            throw verifyError;
        }
    } catch (error) {
        console.error('Google login error:', error);
        console.error('Error stack:', error.stack);
        res.status(500).json({
            success: false,
            error: 'Lỗi xác thực Google: ' + error.message,
            details: error.stack
        });
    }
});

// ================== API CẬP NHẬT THÔNG TIN USER ==================
app.put('/users/:userId', authenticateJWT(), async (req, res) => {
    try {
        const userId = req.params.userId;
        const { full_name, email, phone, address } = req.body;

        // Validate
        if (!full_name || !email) {
            return res.status(400).json({
                success: false,
                error: 'Vui lòng điền đầy đủ thông tin bắt buộc'
            });
        }

        // Validate email format
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(email)) {
            return res.status(400).json({
                success: false,
                error: 'Email không hợp lệ'
            });
        }

        // Validate phone format (10 digits)
        if (phone && !/^[0-9]{10}$/.test(phone)) {
            return res.status(400).json({
                success: false,
                error: 'Số điện thoại không hợp lệ'
            });
        }

        // Check if email is already used by another user
        const [existingUsers] = await pool.query(
            'SELECT * FROM users WHERE email = ? AND user_id != ?',
            [email, userId]
        );

        if (existingUsers.length > 0) {
            return res.status(400).json({
                success: false,
                error: 'Email đã được sử dụng bởi người dùng khác'
            });
        }

        // Update user
        const [result] = await pool.query(
            'UPDATE users SET ? WHERE user_id = ?',
            [{
                full_name,
                email,
                phone: phone || null,
                address: address || null
            }, userId]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({
                success: false,
                error: 'Không tìm thấy người dùng'
            });
        }

        // Get updated user data
        const [users] = await pool.query(
            'SELECT * FROM users WHERE user_id = ?',
            [userId]
        );

        if (users.length === 0) {
            return res.status(404).json({
                success: false,
                error: 'Không tìm thấy người dùng'
            });
        }

        const user = users[0];

        // Return updated user data (without password)
        const userResponse = {
            userId: user.user_id,
            username: user.username,
            full_name: user.full_name,
            email: user.email,
            role: user.role,
            phone: user.phone,
            address: user.address
        };

        res.json({
            success: true,
            message: 'Cập nhật thông tin thành công',
            user: userResponse
        });
    } catch (err) {
        console.error('Lỗi cập nhật thông tin:', err);
        res.status(500).json({
            success: false,
            error: 'Lỗi server khi cập nhật thông tin'
        });
    }
});

// ================== API GỬI OTP ==================
app.post('/send-otp', async (req, res) => {
    try {
        const { email } = req.body;
        if (!email) {
            return res.status(400).json({
                success: false,
                error: 'Email là bắt buộc'
            });
        }

        // Generate 6-digit OTP
        const otp = Math.floor(100000 + Math.random() * 900000).toString();

        // Format time in Vietnamese locale
        const expiryTime = new Date(Date.now() + 15 * 60 * 1000); // 15 minutes from now
        const formattedTime = expiryTime.toLocaleString('vi-VN', {
            hour: '2-digit',
            minute: '2-digit',
            day: '2-digit',
            month: '2-digit',
            year: 'numeric'
        }).replace(',', ' -');

        // Prepare template params
        const templateParams = {
            passcode: otp,
            time: formattedTime,
            email: email
        };

        // Send email using EmailJS
        const response = await fetch('https://api.emailjs.com/api/v1.0/email/send', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'origin': 'http://localhost:8080'
            },
            body: JSON.stringify({
                service_id: 'service_od6l0nu',
                template_id: 'template_y0gfat7',
                user_id: 'eFaqcexOZJb9-dlax',
                template_params: templateParams
            })
        });

        const responseText = await response.text();
        console.log('EmailJS response text:', responseText);

        if (responseText.trim() === 'OK') {
            // Thành công!
            return res.json({
                success: true,
                message: 'OTP đã được gửi đến email của bạn',
                otp: otp // For development only
            });
        }

        let responseData;
        try {
            responseData = JSON.parse(responseText);
        } catch (parseError) {
            // Nếu không phải JSON, trả về luôn nội dung lỗi cho client
            console.error('Error parsing EmailJS response:', responseText);
            return res.status(500).json({
                success: false,
                error: 'EmailJS raw error: ' + responseText
            });
        }

        if (!response.ok || responseData.status !== 200) {
            return res.status(500).json({
                success: false,
                error: 'EmailJS error: ' + (responseData.text || 'Unknown error')
            });
        }

        res.json({
            success: true,
            message: 'OTP đã được gửi đến email của bạn',
            otp: otp // For development only
        });
    } catch (err) {
        console.error('Detailed error in send-otp:', err);
        res.status(500).json({
            success: false,
            error: 'Lỗi server khi gửi OTP: ' + err.message
        });
    }
});

// Khởi động server
const PORT = 8080;

const startServer = async () => {
    await refreshKnowledgeAfterProductChange();

    app.listen(PORT, () => {
        console.log(`🚀 Server chạy trên http://localhost:${PORT}`);
    });
};

startServer().catch(err => {
    console.error('Khong the khoi dong server:', err);
    process.exit(1);
});