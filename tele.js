const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const axios = require('axios');
require('dotenv').config();

const app = express();

// Middleware
app.use(cors());
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));

// Telegram Bot Configuration
const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '8403361554:AAE5O9NHKY4wGNU5-jZJlASTd69bBLPXcmI';
const TELEGRAM_CHAT_ID = process.env.TELEGRAM_CHAT_ID || '1179617605'; // Your chat ID
const TELEGRAM_API_URL = `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}`;

// Store to track form submissions (in production, use a database)
const submissions = new Map();

// Helper function to send message to Telegram
async function sendToTelegram(message, chatId = TELEGRAM_CHAT_ID) {
    try {
        const response = await axios.post(`${TELEGRAM_API_URL}/sendMessage`, {
            chat_id: chatId,
            text: message,
            parse_mode: 'HTML'
        });
        return response.data;
    } catch (error) {
        console.error('Error sending to Telegram:', error.response?.data || error.message);
        throw error;
    }
}

// Format contact form data for Telegram
function formatContactData(data) {
    const timestamp = new Date().toLocaleString('en-US', {
        timeZone: 'Asia/Phnom_Penh',
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
    });

    return `
<b>📧 NEW CONTACT FORM SUBMISSION</b>
<b>════════════════════════════</b>

<b>👤 Name:</b> ${data.name || 'Not provided'}
<b>📧 Email:</b> ${data.email || 'Not provided'}
<b>📱 Phone:</b> ${data.phone || 'Not provided'}
<b>📋 Subject:</b> ${data.subject || 'No subject'}

<b>📝 Message:</b>
${data.message || 'No message provided'}

<b>════════════════════════════</b>
<b>🕐 Time:</b> ${timestamp}
<b>🌐 IP:</b> ${data.ip || 'Unknown'}
<b>📍 Location:</b> ${data.location || 'Unknown'}
<b>💻 User Agent:</b> ${data.userAgent?.substring(0, 100) || 'Unknown'}...

<b>📊 Status:</b> ⏳ Pending Review
<b>🔗 ID:</b> ${data.submissionId || 'N/A'}
    `;
}

// Generate a unique submission ID
function generateSubmissionId() {
    return 'SUB_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
}

// Get client IP address
function getClientIP(req) {
    return req.headers['x-forwarded-for'] || 
           req.connection.remoteAddress || 
           req.socket.remoteAddress ||
           req.connection.socket.remoteAddress;
}

// Get approximate location from IP (using free service)
async function getLocationFromIP(ip) {
    if (ip === '127.0.0.1' || ip.startsWith('192.168.')) {
        return 'Local Network';
    }
    
    try {
        const response = await axios.get(`http://ip-api.com/json/${ip}?fields=status,country,city`);
        if (response.data.status === 'success') {
            return `${response.data.city}, ${response.data.country}`;
        }
        return 'Unknown Location';
    } catch (error) {
        return 'Location Unknown';
    }
}

// ========== API ENDPOINTS ==========

// 1. Submit contact form
app.post('/api/contact', async (req, res) => {
    try {
        const formData = req.body;
        
        // Generate submission ID
        const submissionId = generateSubmissionId();
        
        // Get client info
        const clientIP = getClientIP(req);
        const location = await getLocationFromIP(clientIP);
        
        // Prepare complete data
        const completeData = {
            ...formData,
            submissionId,
            ip: clientIP,
            location,
            userAgent: req.headers['user-agent'],
            timestamp: new Date().toISOString()
        };
        
        // Store submission
        submissions.set(submissionId, completeData);
        
        // Format message for Telegram
        const telegramMessage = formatContactData(completeData);
        
        // Send to Telegram
        const telegramResult = await sendToTelegram(telegramMessage);
        
        // Create keyboard for Telegram
        const keyboard = {
            inline_keyboard: [
                [
                    {
                        text: '✅ Mark as Reviewed',
                        callback_data: `review_${submissionId}`
                    },
                    {
                        text: '📞 Call Back',
                        callback_data: `callback_${submissionId}`
                    }
                ],
                [
                    {
                        text: '📧 Send Auto-Reply',
                        callback_data: `autoreply_${submissionId}`
                    },
                    {
                        text: '🗑️ Delete',
                        callback_data: `delete_${submissionId}`
                    }
                ],
                [
                    {
                        text: '📊 View All Submissions',
                        callback_data: 'view_all'
                    }
                ]
            ]
        };
        
        // Send follow-up message with actions
        await axios.post(`${TELEGRAM_API_URL}/sendMessage`, {
            chat_id: TELEGRAM_CHAT_ID,
            text: `<b>📋 ACTIONS REQUIRED</b>\n\nSelect an action for submission: <code>${submissionId}</code>`,
            parse_mode: 'HTML',
            reply_markup: keyboard
        });
        
        // Send confirmation to user (simulate email)
        const userConfirmation = `
📧 <b>Thank You for Contacting!</b>

Dear ${formData.name},

Thank you for reaching out through my portfolio website. I have received your message and will get back to you within 24 hours.

<b>Submission Details:</b>
• ID: ${submissionId}
• Time: ${new Date().toLocaleString()}
• Status: Received ✅

<b>Message Preview:</b>
"${formData.message?.substring(0, 100)}${formData.message?.length > 100 ? '...' : ''}"

<i>Best regards,</i>
<b>Rathana</b>
        `;
        
        // If user provided email, send confirmation (in real app, use email service)
        if (formData.email) {
            console.log(`Confirmation would be sent to: ${formData.email}`);
            // Here you would integrate with your email service (Nodemailer, SendGrid, etc.)
        }
        
        res.json({
            success: true,
            message: 'Form submitted successfully!',
            submissionId,
            telegramMessageId: telegramResult.result?.message_id
        });
        
    } catch (error) {
        console.error('Error processing form:', error);
        res.status(500).json({
            success: false,
            message: 'Error submitting form. Please try again.'
        });
    }
});

// 2. Handle Telegram callback queries (button clicks)
app.post('/api/telegram/webhook', async (req, res) => {
    try {
        const update = req.body;
        
        if (update.callback_query) {
            const { data, message, from } = update.callback_query;
            const chatId = message.chat.id;
            const messageId = message.message_id;
            
            // Handle different callback actions
            if (data.startsWith('review_')) {
                const submissionId = data.replace('review_', '');
                const submission = submissions.get(submissionId);
                
                if (submission) {
                    submission.status = 'Reviewed';
                    submission.reviewedBy = from.username || from.first_name;
                    submission.reviewedAt = new Date().toISOString();
                    
                    await axios.post(`${TELEGRAM_API_URL}/editMessageText`, {
                        chat_id: chatId,
                        message_id: messageId,
                        text: `✅ <b>SUBMISSION REVIEWED</b>\n\nSubmission <code>${submissionId}</code> has been marked as reviewed by ${from.first_name}.`,
                        parse_mode: 'HTML'
                    });
                    
                    // Send notification
                    await sendToTelegram(
                        `📋 Submission ${submissionId} reviewed by ${from.first_name}`,
                        chatId
                    );
                }
            }
            else if (data.startsWith('callback_')) {
                const submissionId = data.replace('callback_', '');
                const submission = submissions.get(submissionId);
                
                if (submission) {
                    await axios.post(`${TELEGRAM_API_URL}/sendMessage`, {
                        chat_id: chatId,
                        text: `📞 <b>CALL BACK REQUESTED</b>\n\nFor: ${submission.name}\nPhone: ${submission.phone || 'Not provided'}\nEmail: ${submission.email}\n\nSubmission ID: <code>${submissionId}</code>`,
                        parse_mode: 'HTML'
                    });
                }
            }
            else if (data.startsWith('autoreply_')) {
                const submissionId = data.replace('autoreply_', '');
                const submission = submissions.get(submissionId);
                
                if (submission) {
                    const autoReply = `
📧 <b>AUTO-REPLY SENT</b>

To: ${submission.email}
Subject: Re: ${submission.subject}

Dear ${submission.name},

Thank you for your message. This is an automatic reply to let you know that I have received your inquiry and will respond personally within 24 hours.

Best regards,
Rathana
                    `;
                    
                    await axios.post(`${TELEGRAM_API_URL}/sendMessage`, {
                        chat_id: chatId,
                        text: autoReply,
                        parse_mode: 'HTML'
                    });
                }
            }
            else if (data.startsWith('delete_')) {
                const submissionId = data.replace('delete_', '');
                submissions.delete(submissionId);
                
                await axios.post(`${TELEGRAM_API_URL}/editMessageText`, {
                    chat_id: chatId,
                    message_id: messageId,
                    text: `🗑️ <b>SUBMISSION DELETED</b>\n\nSubmission <code>${submissionId}</code> has been deleted.`,
                    parse_mode: 'HTML'
                });
            }
            else if (data === 'view_all') {
                const allSubmissions = Array.from(submissions.values());
                
                if (allSubmissions.length === 0) {
                    await axios.post(`${TELEGRAM_API_URL}/sendMessage`, {
                        chat_id: chatId,
                        text: '📊 <b>NO SUBMISSIONS FOUND</b>\n\nThere are no active submissions.',
                        parse_mode: 'HTML'
                    });
                } else {
                    let message = '📊 <b>ALL SUBMISSIONS</b>\n\n';
                    
                    allSubmissions.forEach((sub, index) => {
                        message += `${index + 1}. <b>${sub.name}</b> - ${sub.email}\n`;
                        message += `   📝 ${sub.message?.substring(0, 50)}...\n`;
                        message += `   🕐 ${new Date(sub.timestamp).toLocaleDateString()}\n`;
                        message += `   🔗 ID: <code>${sub.submissionId}</code>\n\n`;
                    });
                    
                    await axios.post(`${TELEGRAM_API_URL}/sendMessage`, {
                        chat_id: chatId,
                        text: message,
                        parse_mode: 'HTML'
                    });
                }
            }
            
            // Answer callback query
            await axios.post(`${TELEGRAM_API_URL}/answerCallbackQuery`, {
                callback_query_id: update.callback_query.id
            });
        }
        
        res.sendStatus(200);
    } catch (error) {
        console.error('Error handling webhook:', error);
        res.sendStatus(500);
    }
});

// 3. Get all submissions (admin endpoint)
app.get('/api/submissions', (req, res) => {
    const allSubmissions = Array.from(submissions.values());
    res.json({
        success: true,
        count: allSubmissions.length,
        submissions: allSubmissions
    });
});

// 4. Get single submission by ID
app.get('/api/submissions/:id', (req, res) => {
    const submission = submissions.get(req.params.id);
    
    if (submission) {
        res.json({
            success: true,
            submission
        });
    } else {
        res.status(404).json({
            success: false,
            message: 'Submission not found'
        });
    }
});

// 5. Telegram bot commands webhook setup
app.post(`/bot${TELEGRAM_BOT_TOKEN}`, async (req, res) => {
    try {
        const update = req.body;
        
        if (update.message) {
            const { text, chat, from } = update.message;
            
            // Handle commands
            if (text === '/start') {
                await sendToTelegram(
                    `👋 Welcome ${from.first_name}!\n\nI am your portfolio contact form bot.\n\n<b>Available Commands:</b>\n/submissions - View all form submissions\n/stats - Get statistics\n/help - Show help`,
                    chat.id
                );
            }
            else if (text === '/submissions') {
                const allSubmissions = Array.from(submissions.values());
                
                if (allSubmissions.length === 0) {
                    await sendToTelegram('No submissions yet.', chat.id);
                } else {
                    let message = `📊 <b>Recent Submissions (${allSubmissions.length})</b>\n\n`;
                    
                    allSubmissions.slice(-5).forEach((sub, index) => {
                        message += `<b>${index + 1}. ${sub.name}</b>\n`;
                        message += `   📧 ${sub.email}\n`;
                        message += `   📅 ${new Date(sub.timestamp).toLocaleDateString()}\n`;
                        message += `   🔗 ID: <code>${sub.submissionId}</code>\n\n`;
                    });
                    
                    await sendToTelegram(message, chat.id);
                }
            }
            else if (text === '/stats') {
                const allSubmissions = Array.from(submissions.values());
                const today = new Date().toDateString();
                const todaySubmissions = allSubmissions.filter(sub => 
                    new Date(sub.timestamp).toDateString() === today
                );
                
                const statsMessage = `
📈 <b>PORTFOLIO STATISTICS</b>

<b>Total Submissions:</b> ${allSubmissions.length}
<b>Today's Submissions:</b> ${todaySubmissions.length}
<b>Pending Review:</b> ${allSubmissions.filter(s => !s.status).length}

<b>Top Hours:</b> ${getTopHours(allSubmissions)}
<b>Top Days:</b> ${getTopDays(allSubmissions)}
                `;
                
                await sendToTelegram(statsMessage, chat.id);
            }
            else if (text === '/help') {
                const helpMessage = `
🆘 <b>HELP - PORTFOLIO BOT</b>

<b>Commands:</b>
/start - Start the bot
/submissions - View recent submissions
/stats - View statistics
/help - Show this help message

<b>Form Submission:</b>
When someone submits the contact form on your portfolio, you'll receive:
1. Detailed submission info
2. Interactive buttons for actions
3. User confirmation (simulated)

<b>Setup:</b>
1. Make sure your bot token is correct
2. Set your chat ID in environment variables
3. Deploy this server online (Render, Railway, etc.)
4. Update your portfolio form to point to this server
                `;
                
                await sendToTelegram(helpMessage, chat.id);
            }
        }
        
        res.sendStatus(200);
    } catch (error) {
        console.error('Error processing bot message:', error);
        res.sendStatus(500);
    }
});

// Helper functions for statistics
function getTopHours(submissions) {
    const hourCounts = {};
    submissions.forEach(sub => {
        const hour = new Date(sub.timestamp).getHours();
        hourCounts[hour] = (hourCounts[hour] || 0) + 1;
    });
    
    const topHours = Object.entries(hourCounts)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([hour, count]) => `${hour}:00 (${count})`)
        .join(', ');
    
    return topHours || 'No data';
}

function getTopDays(submissions) {
    const dayCounts = {};
    submissions.forEach(sub => {
        const day = new Date(sub.timestamp).toLocaleDateString('en-US', { weekday: 'long' });
        dayCounts[day] = (dayCounts[day] || 0) + 1;
    });
    
    const topDays = Object.entries(dayCounts)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([day, count]) => `${day} (${count})`)
        .join(', ');
    
    return topDays || 'No data';
}

// 6. Health check endpoint
app.get('/health', (req, res) => {
    res.json({
        status: 'healthy',
        timestamp: new Date().toISOString(),
        submissions: submissions.size,
        bot: TELEGRAM_BOT_TOKEN ? 'Connected' : 'Not configured'
    });
});

// 7. Setup webhook for Telegram
app.get('/setup-webhook', async (req, res) => {
    try {
        const webhookUrl = `${req.protocol}://${req.get('host')}/bot${TELEGRAM_BOT_TOKEN}`;
        
        const response = await axios.post(`${TELEGRAM_API_URL}/setWebhook`, {
            url: webhookUrl
        });
        
        res.json({
            success: true,
            message: 'Webhook set successfully',
            webhookUrl,
            response: response.data
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Failed to set webhook',
            error: error.message
        });
    }
});

// Start server
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`🚀 Server running on port ${PORT}`);
    console.log(`🤖 Telegram Bot Token: ${TELEGRAM_BOT_TOKEN ? 'Configured' : 'Missing'}`);
    console.log(`📊 Health check: http://localhost:${PORT}/health`);
    console.log(`🔗 API endpoint: http://localhost:${PORT}/api/contact`);
    console.log(`🌐 Webhook setup: http://localhost:${PORT}/setup-webhook`);
});
// ============================================================================
// UPDATED CONTACT FORM HANDLER WITH TELEGRAM INTEGRATION
// ============================================================================

function initContactForm() {
    const contactForm = document.getElementById('contactForm');
    const messageTextarea = document.getElementById('message');
    const charCountElement = document.getElementById('charCount');
    const submitBtn = document.getElementById('submitBtn');
    const formLoader = document.getElementById('formLoader');
    const formSuccess = document.getElementById('formSuccess');
    const formError = document.getElementById('formError');
    
    if (!contactForm) return;
    
    // Telegram Bot Server URL (Change this to your deployed server URL)
    const TELEGRAM_SERVER_URL = 'https://your-domain.com/api/contact'; // Change this!
    
    // Character counter
    if (messageTextarea && charCountElement) {
        messageTextarea.addEventListener('input', function() {
            const currentLength = this.value.length;
            charCountElement.textContent = currentLength;
            
            if (currentLength > 450) {
                charCountElement.classList.add('warning');
            } else {
                charCountElement.classList.remove('warning');
            }
            
            if (currentLength > 500) {
                this.value = this.value.substring(0, 500);
                charCountElement.textContent = 500;
            }
        });
    }
    
    // Form submission with Telegram integration
    contactForm.addEventListener('submit', async function(e) {
        e.preventDefault();
        
        // Validate form
        const isValid = validateForm();
        
        if (isValid) {
            // Show loading state
            submitBtn.disabled = true;
            formLoader.hidden = false;
            submitBtn.querySelector('.btn-text').textContent = 'Sending to Telegram...';
            
            // Hide previous messages
            formSuccess.hidden = true;
            formError.hidden = true;
            
            try {
                // Get form data
                const formData = new FormData(contactForm);
                const data = Object.fromEntries(formData);
                
                // Add additional information
                const completeData = {
                    ...data,
                    page: window.location.href,
                    referrer: document.referrer,
                    screenResolution: `${window.screen.width}x${window.screen.height}`,
                    language: navigator.language,
                    platform: navigator.platform
                };
                
                // Send to Telegram Bot Server
                const response = await fetch(TELEGRAM_SERVER_URL, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                    },
                    body: JSON.stringify(completeData)
                });
                
                const result = await response.json();
                
                if (result.success) {
                    // Show success message with submission ID
                    formSuccess.innerHTML = `
                        <i class="fas fa-check-circle"></i>
                        <div>
                            <strong>Message sent successfully!</strong>
                            <p>I'll get back to you soon.</p>
                            <small>Submission ID: ${result.submissionId}</small>
                        </div>
                    `;
                    formSuccess.hidden = false;
                    
                    // Reset form
                    contactForm.reset();
                    charCountElement.textContent = '0';
                    
                    // Show confirmation animation
                    showConfirmationAnimation(result.submissionId);
                    
                    // Send confirmation to Telegram (optional)
                    await sendTelegramConfirmation(result.submissionId);
                    
                } else {
                    throw new Error(result.message || 'Failed to send message');
                }
                
            } catch (error) {
                console.error('Form submission error:', error);
                
                // Show error message
                formError.innerHTML = `
                    <i class="fas fa-exclamation-circle"></i>
                    <div>
                        <strong>Something went wrong!</strong>
                        <p>${error.message}</p>
                        <small>You can also email me directly at hello@johndoe.dev</small>
                    </div>
                `;
                formError.hidden = false;
                
            } finally {
                // Reset button state
                submitBtn.disabled = false;
                formLoader.hidden = true;
                submitBtn.querySelector('.btn-text').textContent = 'Send Message';
                
                // Hide messages after 10 seconds
                setTimeout(() => {
                    formSuccess.hidden = true;
                    formError.hidden = true;
                }, 10000);
            }
        }
    });
    
    // Validation functions (keep your existing validation code)
    function validateForm() {
        // Your existing validation logic
        return true;
    }
    
    function validateField(field) {
        // Your existing field validation
        return true;
    }
    
    function showFieldError(field, message) {
        // Your existing error display
    }
    
    function clearFieldError(field) {
        // Your existing error clearing
    }
    
    function isValidEmail(email) {
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        return emailRegex.test(email);
    }
    
    // Show confirmation animation
    function showConfirmationAnimation(submissionId) {
        const confetti = document.createElement('div');
        confetti.className = 'confetti-container';
        confetti.innerHTML = `
            <div class="confetti"></div>
            <div class="confetti"></div>
            <div class="confetti"></div>
            <div class="confetti"></div>
            <div class="confetti"></div>
        `;
        document.body.appendChild(confetti);
        
        // Remove after animation
        setTimeout(() => {
            confetti.remove();
        }, 3000);
        
        // Show notification
        showNotification('✅ Message sent to Telegram successfully!');
    }
    
    // Send confirmation to Telegram
    async function sendTelegramConfirmation(submissionId) {
        try {
            await fetch(`${TELEGRAM_SERVER_URL}/confirm`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    submissionId,
                    action: 'user_notified',
                    timestamp: new Date().toISOString()
                })
            });
        } catch (error) {
            console.log('Telegram confirmation not sent:', error);
        }
    }
    
    // Notification system
    function showNotification(message) {
        const notification = document.createElement('div');
        notification.className = 'notification';
        notification.textContent = message;
        notification.style.cssText = `
            position: fixed;
            top: 20px;
            right: 20px;
            background: #10b981;
            color: white;
            padding: 12px 24px;
            border-radius: 8px;
            box-shadow: 0 4px 12px rgba(0,0,0,0.15);
            z-index: 9999;
            animation: slideIn 0.3s ease;
        `;
        
        document.body.appendChild(notification);
        
        // Remove after 3 seconds
        setTimeout(() => {
            notification.style.animation = 'slideOut 0.3s ease';
            setTimeout(() => notification.remove(), 300);
        }, 3000);
    }
    
    // Add CSS for animations
    const style = document.createElement('style');
    style.textContent = `
        @keyframes slideIn {
            from {
                transform: translateX(100%);
                opacity: 0;
            }
            to {
                transform: translateX(0);
                opacity: 1;
            }
        }
        
        @keyframes slideOut {
            from {
                transform: translateX(0);
                opacity: 1;
            }
            to {
                transform: translateX(100%);
                opacity: 0;
            }
        }
        
        .confetti-container {
            position: fixed;
            top: 0;
            left: 0;
            width: 100%;
            height: 100%;
            pointer-events: none;
            z-index: 9998;
        }
        
        .confetti {
            position: absolute;
            width: 10px;
            height: 20px;
            background: linear-gradient(45deg, #64ffda, #f72585, #4361ee);
            opacity: 0.8;
            animation: fall 3s linear forwards;
        }
        
        @keyframes fall {
            to {
                transform: translateY(100vh) rotate(360deg);
                opacity: 0;
            }
        }
        
        .notification {
            font-family: var(--font-mono);
            font-size: 14px;
        }
    `;
    document.head.appendChild(style);
}

// Initialize when DOM is loaded
document.addEventListener('DOMContentLoaded', function() {
    initContactForm();
    console.log('📱 Telegram-integrated contact form loaded!');
});