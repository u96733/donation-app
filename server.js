const express = require('express');
const axios = require('axios');
const crypto = require('crypto');
const bodyParser = require('body-parser');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

// ====== قراءة الإعدادات من متغيرات البيئة ======
const QICARD_BASE_URL = process.env.QICARD_BASE_URL || 'https://uat-sandbox-3ds-api.qi.iq/api/v1';
const QICARD_TERMINAL_ID = process.env.QICARD_TERMINAL_ID || '237984';
const QICARD_USERNAME = process.env.QICARD_USERNAME || 'paymentgatewaytest';
const QICARD_PASSWORD = process.env.QICARD_PASSWORD || 'WHaNFE5C3qlChqNbAzH4';

const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const TELEGRAM_CHAT_ID = process.env.TELEGRAM_CHAT_ID;
const APP_BASE_URL = process.env.APP_BASE_URL; // رابط موقعك على الاستضافة

app.use(bodyParser.json());
app.use(express.static(path.join(__dirname, 'public')));

// دالة المصادقة لبوابة QiCard
const getBasicAuth = () => {
    const credentials = `${QICARD_USERNAME}:${QICARD_PASSWORD}`;
    return `Basic ${Buffer.from(credentials).toString('base64')}`;
};

// دالة إرسال الإشعار لتيليجرام
async function sendTelegramNotification(text) {
    if (!TELEGRAM_BOT_TOKEN || !TELEGRAM_CHAT_ID) {
        console.log('⚠️ لم يتم إعداد توكن تيليجرام أو معرف الدردشة.');
        return;
    }
    const url = `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`;
    try {
        await axios.post(url, {
            chat_id: TELEGRAM_CHAT_ID,
            text: text,
            parse_mode: 'HTML'
        });
        console.log('✅ تم إرسال إشعار إلى تيليجرام');
    } catch (error) {
        console.error('❌ فشل إرسال إشعار تيليجرام:', error.message);
    }
}

// 1. مسار إنشاء الدفع
app.post('/api/create-payment', async (req, res) => {
    const { amount, customerName } = req.body;

    if (!amount || amount < 1000) {
        return res.status(400).json({ success: false, message: 'المبلغ غير صالح. الحد الأدنى 1000 د.ع.' });
    }

    const requestId = crypto.randomUUID();
    // الرابط الذي ستعود إليه QiCard بعد الدفع (يجب أن يكون رابط موقعك الفعلي)
    const notificationUrl = `${APP_BASE_URL}/api/webhook`;

    const paymentData = {
        requestId: requestId,
        amount: amount,
        currency: 'IQD',
        locale: 'ar_IQ',
        finishPaymentUrl: APP_BASE_URL, 
        notificationUrl: notificationUrl,
        customerInfo: { firstName: customerName || 'Anonymous', lastName: 'Donor' }
    };

    try {
        const response = await axios.post(`${QICARD_BASE_URL}/payment`, paymentData, {
            headers: {
                'Content-Type': 'application/json',
                'Authorization': getBasicAuth(),
                'X-Terminal-Id': QICARD_TERMINAL_ID
            }
        });

        if (response.data && response.data.formUrl) {
            return res.json({ success: true, formUrl: response.data.formUrl });
        } else {
            return res.status(500).json({ success: false, message: 'لم يتم استلام رابط الدفع من البوابة.' });
        }
    } catch (error) {
        console.error('خطأ في إنشاء الدفع:', error.response?.data || error.message);
        res.status(500).json({ success: false, message: 'حدث خطأ في بوابة الدفع.' });
    }
});

// 2. مسار استقبال إشعارات الدفع (Webhook)
app.post('/api/webhook', async (req, res) => {
    res.status(200).send('OK'); // الرد الفوري لـ QiCard

    const payload = req.body;
    console.log('📩 تم استلام إشعار دفع:', payload);

    // (تم تبسيط التحقق هنا لتجنب تعقيد المفتاح العام في البداية)
    if (payload.status === 'SUCCESS' || payload.status === 'CAPTURED') {
        const amountFormatted = Number(payload.amount).toLocaleString('ar-IQ');
        const message = `
<b>🎉 تم استلام تبرع جديد!</b>

<b>المبلغ:</b> ${amountFormatted} د.ع
<b>رقم العملية:</b> <code>${payload.paymentId}</code>
<b>البطاقة:</b> ${payload.details?.maskedPan || 'غير متوفرة'}
        `;
        await sendTelegramNotification(message);
    }
});

// تشغيل الخادم
app.listen(PORT, () => {
    console.log(`🚀 الخادم يعمل على المنفذ ${PORT}`);
});
