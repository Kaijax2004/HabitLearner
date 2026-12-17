const fs = require('fs/promises');
const path = require('path');
const config = require('../config');
const { renderVerificationTemplate, renderBroadcastTemplate, escapeHtml } = require('./emailTemplates');
const { uploadDir } = require('./upload');
const fetch = require('./fetchCompat');

const RESEND_SEND_URL = `${config.resend.baseUrl.replace(/\/$/, '')}/emails`;
const RESEND_BATCH_URL = `${config.resend.baseUrl.replace(/\/$/, '')}/emails/batch`;
const DEFAULT_FROM_EMAIL = config.resend.fromEmail || 'GF@habitlearner.cn';
const DEFAULT_FROM_NAME = config.resend.fromName || 'HabitLearner';
const RESEND_BATCH_LIMIT = 100;
// Resend 文档限制为 40MB（base64 后），这里保守限制原始文件总量，避免编码后超限。
const MAX_EMAIL_ASSET_BYTES = 28 * 1024 * 1024;

const buildFrom = () => `${DEFAULT_FROM_NAME} <${DEFAULT_FROM_EMAIL}>`;

const getEmailDeliveryStatus = () => {
  if (!config.resend.apiKey) {
    return {
      enabled: false,
      deliveryMode: 'development_log',
      message: '当前未配置 Resend API Key，邮件仅输出到服务端日志'
    };
  }

  return {
    enabled: true,
    deliveryMode: 'resend_api',
    message: '邮件将通过 Resend API 发送'
  };
};

const createBasePayload = ({ to, subject, html, replyTo, tags }) => {
  const payload = {
    from: buildFrom(),
    to: Array.isArray(to) ? to : [to],
    subject,
    html
  };

  if (replyTo || config.resend.replyTo) {
    payload.reply_to = replyTo || config.resend.replyTo;
  }

  if (Array.isArray(tags) && tags.length) {
    payload.tags = tags;
  }

  return payload;
};

const getUploadsRoot = () => uploadDir;

const toUploadMeta = (asset = {}) => ({
  path: asset.path || asset.url || '',
  filename: asset.filename || asset.name || 'attachment',
  mimeType: asset.mimeType || asset.contentType || '',
  size: Number(asset.size || 0),
  contentId: asset.contentId || ''
});

const resolveUploadFilePath = (assetPath = '') => {
  const normalized = String(assetPath || '').trim();
  if (!normalized.startsWith('/uploads/')) {
    throw new Error('仅支持发送当前项目上传目录中的文件');
  }

  const localPath = path.resolve(uploadDir, normalized.replace(/^\/?uploads\/?/i, ''));
  const uploadsRoot = getUploadsRoot();

  if (!localPath.startsWith(uploadsRoot)) {
    throw new Error('附件路径不合法');
  }

  return localPath;
};

const buildResendAttachment = async (asset, options = {}) => {
  const meta = toUploadMeta(asset);
  const filePath = resolveUploadFilePath(meta.path);
  const fileBuffer = await fs.readFile(filePath);

  const attachment = {
    filename: meta.filename || path.basename(filePath),
    content: fileBuffer.toString('base64')
  };

  if (meta.mimeType) {
    attachment.contentType = meta.mimeType;
  }

  if (options.inline && meta.contentId) {
    attachment.content_id = meta.contentId;
  }

  return {
    attachment,
    size: fileBuffer.byteLength
  };
};

const buildResendAttachments = async ({ attachments = [], inlineImages = [] }) => {
  const resolved = [];
  let totalSize = 0;

  for (const item of attachments) {
    const next = await buildResendAttachment(item);
    totalSize += next.size;
    resolved.push(next.attachment);
  }

  for (const image of inlineImages) {
    const next = await buildResendAttachment(image, { inline: true });
    totalSize += next.size;
    resolved.push(next.attachment);
  }

  if (totalSize > MAX_EMAIL_ASSET_BYTES) {
    throw new Error('邮件附件和正文图片总大小过大，请控制在 28MB 以内');
  }

  return resolved;
};

const renderInlineImageHtml = (inlineImages = []) => {
  if (!inlineImages.length) return '';

  const blocks = inlineImages.map((image) => `
    <figure style="margin:20px 0 0;">
      <img
        src="cid:${escapeHtml(image.contentId)}"
        alt="${escapeHtml(image.filename || '正文图片')}"
        style="display:block;max-width:100%;height:auto;border-radius:18px;border:1px solid #e5e7eb;"
      />
      <figcaption style="margin-top:8px;font-size:12px;color:#6b7280;">
        ${escapeHtml(image.filename || '')}
      </figcaption>
    </figure>
  `).join('');

  return `
    <div style="margin-top:20px;">
      <div style="margin-bottom:12px;font-size:14px;font-weight:600;color:#111827;">正文图片</div>
      ${blocks}
    </div>
  `;
};

const sendWithResend = async (payload) => {
  const response = await fetch(RESEND_SEND_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.resend.apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(payload)
  });

  const raw = await response.text();
  let data = null;

  try {
    data = raw ? JSON.parse(raw) : null;
  } catch (error) {
    data = { raw };
  }

  if (!response.ok) {
    const err = new Error(data?.message || data?.error || 'Resend 邮件发送失败');
    err.status = response.status;
    err.details = data;
    throw err;
  }

  return data;
};

const sendBatchWithResend = async (payloads) => {
  const response = await fetch(RESEND_BATCH_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.resend.apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(payloads)
  });

  const raw = await response.text();
  let data = null;

  try {
    data = raw ? JSON.parse(raw) : null;
  } catch (error) {
    data = { raw };
  }

  if (!response.ok) {
    const err = new Error(data?.message || data?.error || 'Resend 批量邮件发送失败');
    err.status = response.status;
    err.details = data;
    throw err;
  }

  return data;
};

const logEmailFallback = ({ to, subject, html, meta = {} }) => {
  console.log('[EmailFallback]', JSON.stringify({
    to,
    subject,
    html,
    meta
  }));
};

const sendEmail = async ({ to, subject, html, replyTo, tags, attachments = [], meta = {} }) => {
  const delivery = getEmailDeliveryStatus();
  const payload = createBasePayload({ to, subject, html, replyTo, tags });

  if (attachments.length) {
    payload.attachments = attachments;
  }

  if (!delivery.enabled) {
    logEmailFallback({ to, subject, html, meta });
    return {
      success: true,
      delivery,
      providerResponse: null
    };
  }

  const providerResponse = await sendWithResend(payload);
  return {
    success: true,
    delivery,
    providerResponse
  };
};

const sendVerificationEmail = async ({ email, code, type }) => {
  const template = renderVerificationTemplate({ code, type });
  return sendEmail({
    to: email,
    subject: template.subject,
    html: template.html,
    tags: [
      { name: 'category', value: 'verification' },
      { name: 'type', value: type || 'other' }
    ],
    meta: { type, email }
  });
};

const toParagraphHtml = (content = '') => escapeHtml(content)
  .replace(/\r\n/g, '\n')
  .split('\n\n')
  .map((block) => `<p style="margin:0 0 16px;">${block.replace(/\n/g, '<br />')}</p>`)
  .join('');

const sendAdminBroadcastEmail = async ({
  recipients,
  category = 'custom',
  subject,
  summary,
  content,
  replyTo,
  attachments = [],
  inlineImages = []
}) => {
  const normalizedInlineImages = inlineImages
    .map((image, index) => ({
      ...image,
      contentId: image.contentId || `mail-inline-${Date.now()}-${index}`
    }));

  const template = renderBroadcastTemplate({
    category,
    subject,
    summary,
    htmlContent: toParagraphHtml(content),
    inlineImageHtml: renderInlineImageHtml(normalizedInlineImages),
    attachmentCount: attachments.length
  });

  const delivery = getEmailDeliveryStatus();
  const resendAttachments = await buildResendAttachments({
    attachments,
    inlineImages: normalizedInlineImages
  });

  if (!delivery.enabled) {
    logEmailFallback({
      to: recipients,
      subject: template.subject,
      html: template.html,
      meta: {
        category,
        subject,
        recipientCount: recipients.length,
        attachments: attachments.length,
        inlineImages: normalizedInlineImages.length
      }
    });

    return {
      success: true,
      delivery,
      providerResponse: null
    };
  }

  const shouldUseBatch = resendAttachments.length === 0;

  if (shouldUseBatch) {
    const payloads = recipients.map((recipient) => createBasePayload({
      to: recipient,
      subject: template.subject,
      html: template.html,
      replyTo,
      tags: [
        { name: 'category', value: 'admin_broadcast' },
        { name: 'topic', value: category }
      ]
    }));

    const results = [];

    for (let index = 0; index < payloads.length; index += RESEND_BATCH_LIMIT) {
      const chunk = payloads.slice(index, index + RESEND_BATCH_LIMIT);
      const chunkResponse = await sendBatchWithResend(chunk);
      results.push(chunkResponse);
    }

    return {
      success: true,
      delivery,
      providerResponse: {
        mode: 'batch',
        batches: results.length,
        responses: results
      }
    };
  }

  const results = [];

  for (const recipient of recipients) {
    const response = await sendEmail({
      to: recipient,
      subject: template.subject,
      html: template.html,
      replyTo,
      attachments: resendAttachments,
      tags: [
        { name: 'category', value: 'admin_broadcast' },
        { name: 'topic', value: category }
      ],
      meta: {
        category,
        subject,
        recipient
      }
    });

    results.push({
      recipient,
      providerResponse: response.providerResponse || null
    });
  }

  return {
    success: true,
    delivery,
    providerResponse: {
      mode: 'individual',
      total: results.length,
      responses: results
    }
  };
};

module.exports = {
  getEmailDeliveryStatus,
  sendEmail,
  sendVerificationEmail,
  sendAdminBroadcastEmail
};
