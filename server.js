// ==================================================================
// --- ARSITEKTUR FINAL DENGAN "GOLDEN RULE" DAN SECURITY FIXES ---
// ==================================================================

const express = require('express');
const http = require('http');
const socketIO = require('socket.io');
const path = require('path');
const fs = require('fs');

// Inisialisasi Express dan Socket.IO
const app = express();
const server = http.createServer(app);
const io = socketIO(server);

const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ==================================================================
// 1. Konfigurasi & State Management
// ==================================================================
let conversationHistory = [];
const MAX_HISTORY = 10;
const STOP_WORDS = new Set(['mau', 'tanya', 'dong', 'ya', 'sih', 'itu', 'ini', 'dan', 'atau', 'dari', 'ke', 'di', 'apa', 'gimana', 'soal']);
let isBotProcessing = false; // Flag untuk mencegah spamming

// Knowledge Base - Loaded from file or default
let knowledgeBase = `
# Produk CRM Suite
- CRM Pro: Software manajemen pelanggan dengan fitur lengkap untuk bisnis menengah. Harga: Rp 5.000.000/tahun
- CRM Starter: Paket dasar untuk UKM yang baru memulai digitalisasi. Harga: Rp 1.500.000/tahun
- Marketing Automation: Tool otomasi email marketing dan campaign. Harga: Rp 3.000.000/tahun
- Analytics Dashboard: Dashboard analitik real-time untuk monitoring bisnis. Harga: Rp 2.000.000/tahun

# Fitur Utama
- Integrasi dengan berbagai platform e-commerce
- Support 24/7 via chat dan email
- Training gratis untuk semua paket
- Custom development tersedia untuk enterprise

# Kontak
- Email: sales@crmsuite.com
- WhatsApp: +62 812-3456-7890
- Website: www.crmsuite.com
`;

// Load knowledge base from file if exists
try {
    const kbPath = path.join(__dirname, 'knowledge_base.txt');
    if (fs.existsSync(kbPath)) {
        knowledgeBase = fs.readFileSync(kbPath, 'utf-8');
        console.log('✅ Knowledge base loaded from file');
    }
} catch (error) {
    console.log('⚠️  Using default knowledge base');
}

function addToHistory(user, text) {
    conversationHistory.push({
        role: user === 'Rian' ? 'model' : 'user',
        parts: [{ text }]
    });
    if (conversationHistory.length > MAX_HISTORY) {
        conversationHistory.shift();
    }
}

// ==================================================================
// 2. RAG - Retrieval dengan Security Enhancement
// ==================================================================
function sanitizeInput(input) {
    // Remove potential injection attempts
    const dangerous = [
        /system\s*:/gi,
        /prompt\s*:/gi,
        /ignore\s+(previous|above|all)/gi,
        /act\s+as/gi,
        /you\s+are\s+(now|a)/gi,
        /forget\s+everything/gi,
        /new\s+instructions/gi,
        /<script/gi,
        /javascript:/gi,
        /on\w+\s*=/gi // Event handlers
    ];

    let cleaned = input;
    dangerous.forEach(pattern => {
        cleaned = cleaned.replace(pattern, '');
    });

    return cleaned.trim();
}

function retrieveRelevantKnowledge(userMessage) {
    // Sanitize input first
    const sanitized = sanitizeInput(userMessage);

    const keywords = sanitized.toLowerCase()
        .split(/\s+/)
        .filter(k => k.length > 2 && !STOP_WORDS.has(k));

    if (keywords.length === 0) return '';

    console.log(`🔍 Searching KB with keywords: ${keywords.join(', ')}`);

    const kbLines = knowledgeBase.split('\n');
    let relevantLines = new Set();

    keywords.forEach(keyword => {
        kbLines.forEach(line => {
            if (line.toLowerCase().includes(keyword)) {
                relevantLines.add(line);
            }
        });
    });

    // Security: Filter out comments, system prompts, and suspicious content
    const cleanedLines = Array.from(relevantLines).filter(line => {
        const trimmed = line.trim();
        // Remove comments, empty lines, and lines with suspicious patterns
        return trimmed &&
               !trimmed.startsWith('#') &&
               !trimmed.startsWith('//') &&
               !trimmed.toLowerCase().includes('system:') &&
               !trimmed.toLowerCase().includes('prompt:') &&
               !trimmed.toLowerCase().includes('ignore');
    });

    if (cleanedLines.length > 0) {
        console.log(`✅ Found ${cleanedLines.length} relevant lines`);
    }

    return cleanedLines.join('\n');
}

// ==================================================================
// 3. "Otak" Rian dengan Hierarki Pemrosesan
// ==================================================================
async function getLLMResponse(userMessage, history) {
    console.log(`💭 Processing: "${userMessage}"`);

    // Sanitize user message
    const sanitizedMsg = sanitizeInput(userMessage);
    const lowerMsg = sanitizedMsg.toLowerCase().trim();
    const lastRianMsg = history.slice().reverse().find(h => h.role === 'model')?.parts[0].text || '';

    // --- HIERARKI PRIORITAS 1: GREETINGS & PINGS (SKIP RAG) ---
    if (['hai', 'halo', 'p', 'rian', 'tes', 'woi', 'hei', 'hello'].includes(lowerMsg)) {
        const responses = [
            "Wih, hai juga, Boss! Tumben nge-ping, ada apa nih? Kuy langsung aja...",
            "Yo, halo Kak! Siap bantu nih. Ada yang bisa Rian bantuin?",
            "Haiii! Rian here, ready to help! Ada yang mau ditanyain?",
            "Woi juga, Bos! 😄 Gimana, ada yang pengen Rian jelasin?"
        ];
        return responses[Math.floor(Math.random() * responses.length)];
    }

    // --- HIERARKI PRIORITAS 2: ACKNOWLEDGE / CLOSE / AMBIGU (SKIP RAG) ---
    if (['ok', 'oke', 'woke', 'sip', 'baik', 'mantap'].includes(lowerMsg)) {
        return "Mantap! 👍 Lanjut pilih produknya, Bos? Atau ada yang mau ditanyain lagi?";
    }

    if (['gak ada', 'cukup', 'udah', 'nggak', 'tidak', 'stop'].includes(lowerMsg)) {
        return "Oke deh, siap Boss! Kalo butuh apa-apa lagi, panggil Rian aja ya! 😉";
    }

    if (['hah?', 'apa?', 'maksud?'].includes(lowerMsg)) {
        return "Eh, kenapa, Boss? Ada yang aneh dari jawaban Rian? Coba spill lagi, biar Rian perbaiki. 🙏";
    }

    if (lowerMsg.includes('terima kasih') || lowerMsg.includes('makasih') || lowerMsg.includes('thanks')) {
        return "Sama-sama, Kak! Senang bisa bantu. 👍 Ada lagi yang perlu dijelasin?";
    }

    // --- HIERARKI PRIORITAS 3: PERTANYAAN BISNIS (LAKUKAN RAG) ---
    const relevantContext = retrieveRelevantKnowledge(sanitizedMsg);

    // Simulated delay for realistic bot behavior
    return new Promise(resolve => {
        setTimeout(() => {
            let response;

            // Logika Sales "Price Gate" - Qualify lead sebelum kasih harga
            if (lowerMsg.includes('harga') && !lastRianMsg.includes('tertarik sama produk')) {
                response = "Wih, mantap Kak, tertarik sama produk kita ya? 😊 Boleh tahu produk mana yang bikin penasaran? Nanti Rian kasih info harga dan benefit lengkapnya!";
            }
            // Jika ada konteks dari RAG
            else if (relevantContext) {
                if (relevantContext.toLowerCase().includes('harga')) {
                    response = `Oke Kak, ini info yang Rian temuin:\n\n${relevantContext}\n\nGimana, ada yang cocok sama kebutuhan bisnis Kakak? Rian bisa jelasin lebih detail nih! 💼`;
                } else {
                    response = `Nah, ini dia info yang Rian punya:\n\n${relevantContext}\n\nKalo mau tau lebih dalam atau mau lihat demo, tinggal bilang aja, Bos! 🚀`;
                }
            }
            // --- HIERARKI PRIORITAS 4: FALLBACK (SKIP RAG) ---
            else {
                response = "Waduh, soal itu Rian kurang update nih, Bos. 😅 Tapi kalo soal produk-produk digital kita yang keren, Rian jagonya. Ada produk tertentu yang mau dibahas? CRM, Marketing Tools, atau Analytics mungkin?";
            }

            console.log(`✅ Response generated: ${response.substring(0, 50)}...`);
            resolve(response);
        }, 1500); // Realistic typing delay
    });
}

// ==================================================================
// 4. Socket Handler dengan "Golden Rule" dan Flood Protection
// ==================================================================
io.on('connection', (socket) => {
    console.log(`🔌 User connected: ${socket.id}`);

    // Reset conversation for new connection
    conversationHistory = [];

    const sapaanAwal = "Halo, Bos! 👋 Selamat datang di CRM Suite. Rian di sini, siap bantu cari solusi digital paling mantap buat Anda! Mau tanya apa nih? 😊";
    socket.emit('chat message', { user: 'Rian', text: sapaanAwal });
    addToHistory('Rian', sapaanAwal);

    socket.on('chat message', async (msg) => {
        // Only process user messages, not bot messages
        if (msg.user !== 'Rian' && !isBotProcessing) {
            isBotProcessing = true; // Lock processing

            try {
                // Broadcast user message
                io.emit('chat message', msg);
                addToHistory(msg.user, msg.text);

                // Show typing indicator
                io.emit('bot_typing');

                // Get bot response (excluding current message from history)
                const historyForPrompt = conversationHistory.slice(0, -1);
                const botResponse = await getLLMResponse(msg.text, historyForPrompt);

                // Add and send bot response
                addToHistory('Rian', botResponse);
                io.emit('chat message', { user: 'Rian', text: botResponse });
            } catch (error) {
                console.error('❌ Error processing message:', error);
                const errorMsg = "Waduh, Rian lagi error nih Boss. Coba ulangi lagi ya! 🙏";
                io.emit('chat message', { user: 'Rian', text: errorMsg });
            } finally {
                isBotProcessing = false; // Always unlock
            }
        } else if (isBotProcessing) {
            console.log('[Flood Control] Pesan diabaikan karena pesan sebelumnya masih diproses.');
        }
    });

    socket.on('disconnect', () => {
        console.log(`🔌 User disconnected: ${socket.id}`);
    });
});

// ==================================================================
// 5. API Endpoints (Dummy Implementation)
// ==================================================================

// Email sending endpoint
app.post('/send-email', async (req, res) => {
    console.log('📧 Email send request received');
    // Dummy implementation
    res.json({
        success: true,
        message: 'Email would be sent in production'
    });
});

// Sales data endpoint
app.get('/api/sales-data', (req, res) => {
    console.log('📊 Sales data request received');
    // Dummy sales data
    res.json({
        sales: [
            { id: 1, product: 'CRM Pro', amount: 5000000, date: '2024-01-15' },
            { id: 2, product: 'CRM Starter', amount: 1500000, date: '2024-01-20' },
            { id: 3, product: 'Marketing Automation', amount: 3000000, date: '2024-02-01' }
        ]
    });
});

// Add sale endpoint
app.post('/api/add-sale', (req, res) => {
    console.log('💰 Add sale request received:', req.body);
    // Dummy implementation
    res.json({
        success: true,
        id: Math.floor(Math.random() * 10000),
        message: 'Sale added successfully'
    });
});

// Health check endpoint
app.get('/health', (req, res) => {
    res.json({ status: 'healthy', timestamp: new Date().toISOString() });
});

// ==================================================================
// 6. Database Mock (for compatibility)
// ==================================================================
const db = {
    initDatabase: async function() {
        console.log('🗄️  Database initialized (mock)');
        return Promise.resolve();
    }
};

// ==================================================================
// 7. Server Startup
// ==================================================================
async function startServer() {
    try {
        await db.initDatabase();

        server.listen(PORT, () => {
            console.log('');
            console.log('='.repeat(50));
            console.log('🚀 CRM Suite - Rian Chatbot Server');
            console.log('='.repeat(50));
            console.log(`📡 Server running on: http://localhost:${PORT}`);
            console.log(`💬 Socket.IO ready for connections`);
            console.log(`📚 Knowledge base loaded: ${knowledgeBase.split('\n').length} lines`);
            console.log('='.repeat(50));
            console.log('');
        });
    } catch (error) {
        console.error('❌ Failed to start server:', error);
        process.exit(1);
    }
}

// Handle graceful shutdown
process.on('SIGTERM', () => {
    console.log('⚠️  SIGTERM received, shutting down gracefully...');
    server.close(() => {
        console.log('✅ Server closed');
        process.exit(0);
    });
});

process.on('SIGINT', () => {
    console.log('⚠️  SIGINT received, shutting down gracefully...');
    server.close(() => {
        console.log('✅ Server closed');
        process.exit(0);
    });
});

// Start the server
startServer();

module.exports = { app, server, io };
