import { runHealthChecks } from './_check-health.js';

const ADMIN_CHAT_ID = process.env.MONITOR_CHAT_ID; // 告警发给谁：你的 Telegram chat id

function formatAlert(result) {
  const icon = result.status === 'critical' ? '🔴' : '🟡';
  const label = result.status === 'critical' ? '严重异常' : '数据延迟';
  const failed = result.checks.filter((c) => c.status !== 'ok');
  const lines = failed.map((c) => `${c.status === 'error' ? '❌' : '⚠️'} ${c.label}: ${c.msg}`);
  const bjTime = new Date(result.ts + 8 * 3600000).toISOString().replace('T', ' ').slice(0, 16) + ' BJT';
  return [`${icon} *看板数据${label}*`, '', ...lines, '', `🕐 ${bjTime}`, `🔗 ${process.env.RU7_API_BASE || ''}/api/health`].join('\n');
}

export const config = { maxDuration: 60 };

export default async function handler(req, res) {
  const isCron = process.env.CRON_SECRET && req.headers.authorization === `Bearer ${process.env.CRON_SECRET}`;
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (!isCron) res.setHeader('Cache-Control', 's-maxage=180, stale-while-revalidate=60');
  try {
    const host = req.headers['x-forwarded-host'] || req.headers.host;
    const proto = req.headers['x-forwarded-proto'] || 'https';
    const baseUrl = host ? `${proto}://${host}` : 'https://ru7.one';
    const result = await runHealthChecks(baseUrl);
    if (isCron && result.status !== 'healthy' && process.env.MONITOR_BOT_TOKEN && ADMIN_CHAT_ID) {
      const text = formatAlert(result);
      await fetch(`https://api.telegram.org/bot${process.env.MONITOR_BOT_TOKEN}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: ADMIN_CHAT_ID, text, parse_mode: 'Markdown' }),
      });
    }
    res.status(200).json(result);
  } catch (err) {
    res.status(200).json({ status: 'critical', checks: [], ts: Date.now(), summary: `健康检查失败: ${err.message}` });
  }
}
