const escapeHtml = (value = '') => String(value || '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

const renderShell = ({ preheader = '', title, intro, content, footerNote }) => `
  <!DOCTYPE html>
  <html lang="zh-CN">
    <head>
      <meta charset="UTF-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1.0" />
      <title>${escapeHtml(title)}</title>
    </head>
    <body style="margin:0;padding:0;background:#f5f5f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#111827;">
      <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader)}</div>
      <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="background:#f5f5f5;padding:32px 16px;">
        <tr>
          <td align="center">
            <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:640px;background:#ffffff;border-radius:24px;overflow:hidden;border:1px solid #e5e7eb;">
              <tr>
                <td style="padding:28px 32px;background:#111111;color:#ffffff;">
                  <div style="font-size:14px;letter-spacing:0.24em;text-transform:uppercase;opacity:0.72;">HabitLearner</div>
                  <div style="margin-top:10px;font-size:28px;font-weight:700;">${escapeHtml(title)}</div>
                  <div style="margin-top:10px;font-size:15px;line-height:1.8;color:rgba(255,255,255,0.82);">${escapeHtml(intro)}</div>
                </td>
              </tr>
              <tr>
                <td style="padding:32px;">
                  ${content}
                </td>
              </tr>
              <tr>
                <td style="padding:0 32px 28px;color:#6b7280;font-size:13px;line-height:1.8;">
                  ${escapeHtml(footerNote || '本邮件由 HabitLearner 系统自动发送，请勿直接回复。')}
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
    </body>
  </html>
`;

const verificationSceneMap = {
  password_change: {
    title: '修改密码验证码',
    intro: '你正在进行密码修改操作，请使用下面的验证码完成身份确认。'
  },
  password_reset: {
    title: '找回密码验证码',
    intro: '你正在重置登录密码，请使用下面的验证码设置新的密码。'
  },
  email_login: {
    title: '登录验证码',
    intro: '你正在使用邮箱验证码登录 HabitLearner，请输入下面的验证码完成登录。'
  },
  email_verify: {
    title: '注册验证码',
    intro: '欢迎使用 HabitLearner，请使用下面的验证码完成邮箱验证。'
  },
  other: {
    title: '邮箱验证码',
    intro: '请使用下面的验证码完成本次身份验证操作。'
  }
};

const renderVerificationTemplate = ({ code, type }) => {
  const scene = verificationSceneMap[type] || verificationSceneMap.other;

  const content = `
    <div style="font-size:15px;line-height:1.9;color:#374151;">
      <p style="margin:0 0 20px;">本次验证码 10 分钟内有效，请勿将验证码透露给其他人。</p>
      <div style="display:inline-block;padding:16px 20px;border-radius:18px;background:#111111;color:#ffffff;font-size:28px;font-weight:700;letter-spacing:8px;">
        ${escapeHtml(code)}
      </div>
      <div style="margin-top:24px;padding:18px 20px;border-radius:18px;background:#f9fafb;border:1px solid #e5e7eb;">
        <div style="font-size:14px;font-weight:600;color:#111827;">使用说明</div>
        <ul style="margin:10px 0 0 18px;padding:0;color:#4b5563;">
          <li>验证码仅限本次操作使用。</li>
          <li>验证码过期后需要重新发送。</li>
          <li>如非本人操作，请忽略本邮件并及时检查账户安全。</li>
        </ul>
      </div>
    </div>
  `;

  return {
    subject: `HabitLearner ${scene.title}`,
    html: renderShell({
      preheader: `你的${scene.title}是 ${code}`,
      title: scene.title,
      intro: scene.intro,
      content,
      footerNote: '如果你没有发起此次操作，请直接忽略本邮件。'
    })
  };
};

const renderBroadcastTemplate = ({ category, subject, summary, htmlContent, inlineImageHtml = '', attachmentCount = 0 }) => {
  const introMap = {
    product_update: '这里是 HabitLearner 的近期产品更新与功能动态。',
    activity: '这里是一份面向用户的活动或公告通知。',
    custom: '这里是一封由管理员发送的站内邮件。'
  };

  const content = `
    <div style="font-size:15px;line-height:1.9;color:#374151;">
      ${summary ? `<p style="margin:0 0 18px;">${escapeHtml(summary)}</p>` : ''}
      <div style="border-radius:20px;border:1px solid #e5e7eb;background:#fafafa;padding:20px;">
        ${htmlContent}
        ${inlineImageHtml}
        ${attachmentCount > 0 ? `<div style="margin-top:20px;font-size:13px;color:#6b7280;">本邮件包含 ${attachmentCount} 个附件。</div>` : ''}
      </div>
    </div>
  `;

  return {
    subject,
    html: renderShell({
      preheader: summary || subject,
      title: subject,
      intro: introMap[category] || introMap.custom,
      content,
      footerNote: ''
    })
  };
};

module.exports = {
  renderVerificationTemplate,
  renderBroadcastTemplate,
  escapeHtml
};
