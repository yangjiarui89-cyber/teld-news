/**
 * 特来电测试工作台 · 每日新闻生成器
 * ------------------------------------------------------------------
 * 零第三方依赖：只用 Node 20+ 内置的 fetch / fs / path。
 * 每天由 GitHub Actions 调用一次，抓关键词新闻源 → 生成 site/news.json。
 * 页面读的是同源 news.json，国内浏览器不需要访问任何境外站点。
 *
 * 设计原则：
 *  1) 多源并行、单个失败不影响整体；
 *  2) 抓不到新数据时「不覆盖」已有 news.json，绝不把好数据冲成空；
 *  3) 与历史数据合并，保证右栏始终有足够条目；
 *  4) 所有条目带真实标题、真实链接、真实来源、真实日期，不编造。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(__dirname, '..', 'news.json');
const DAY = 86400000;
const KEEP_DAYS = 4;          // 只保留最近 4 天的新闻
const MAX_INDUSTRY = 40;
const MAX_HEADLINE = 20;

const IND_KW = /充电桩|充电站|充电设施|充电基础设施|充电网络|充电网|充电运营|充电运营商|充电模块|充电枪|充电堆|充电终端|充电量|充电负荷|充电服务|充换电|换电|超充|闪充|兆瓦|液冷|V2G|车网互动|光储充|有序充电|虚拟电厂|补能|新能源车|新能源汽车|电动汽车|电动车|整车|动力电池|锂电池|磷酸铁锂|三元锂|固态电池|电池包|电池管理|电池回收|BMS|储能|构网|电驱|电控|三电|功率半导体|IGBT|SiC|碳化硅|特来电|特锐德|星星充电|云快充|小桔充电|新电途|蔚来|宁德时代|比亚迪|华为数字能源|华为乾崑|国家电网|南方电网|充电联盟|CCC|3C认证|碳中和|光伏|风电|绿电|电力市场|电价|电动重卡|重卡|公交电动化|能源互联网|充电|换电|锂电|电芯|碳酸锂|渗透率|乘联会|以旧换新/i;

const GNEWS = q => `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=zh-CN&gl=CN&ceid=CN:zh-Hans`;
const BING = q => `https://www.bing.com/news/search?q=${encodeURIComponent(q)}&format=rss`;

const IND_QUERIES = [
  '充电桩 充电基础设施', '充电网 充电运营 特来电', '动力电池 固态电池 锂电',
  '储能电站 构网储能', '新能源汽车 销量 政策', '超充 液冷 兆瓦充电',
  '换电 蔚来 宁德时代', 'V2G 车网互动 虚拟电厂', '光储充 充电站',
  '中国充电联盟 充电设施数据', '电动重卡 补能', '光伏 绿电 电价',
  'EV charging station', 'EV battery energy storage'
];
const HEAD_QUERIES = [
  '今日要闻 国内', '财经要闻 今日', '科技新闻 今日', '政策 发布 今日'
];

const FEEDS = [
  ...IND_QUERIES.map(q => ({ u: GNEWS(q), g: 'ind', n: 'Google·' + q })),
  ...HEAD_QUERIES.map(q => ({ u: GNEWS(q), g: 'head', n: 'Google·' + q })),
  ...IND_QUERIES.slice(0, 6).map(q => ({ u: BING(q), g: 'ind', n: 'Bing·' + q })),
  { u: 'http://www.chinanews.com.cn/rss/scroll-news.xml', g: 'head', n: '中新网·滚动' },
  { u: 'http://www.gov.cn/pushinfo/v150203/rss.xml', g: 'head', n: '中国政府网·政策' }
];

const decode = s => String(s || '')
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/<[^>]+>/g, '')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d))
  .replace(/\s+/g, ' ').trim();

function parseRSS(xml, src) {
  const blocks = [...xml.matchAll(/<(item|entry)[\s>][\s\S]*?<\/\1>/g)].map(m => m[0]);
  const pick = (b, tag) => {
    const m = b.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
    return m ? decode(m[1]) : '';
  };
  return blocks.slice(0, 40).map(b => {
    let link = pick(b, 'link');
    if (!link) {
      const le = b.match(/<link[^>]*href=["']([^"']+)["']/i);
      if (le) link = le[1];
    }
    if (!link) link = pick(b, 'guid') || pick(b, 'id');
    let title = pick(b, 'title');
    title = title.replace(/\s+-\s+[^-]{2,20}$/, '').trim();
    const pub = pick(b, 'pubDate') || pick(b, 'published') || pick(b, 'updated') || pick(b, 'dc:date');
    const ts = pub ? Date.parse(pub) : 0;
    const sm = b.match(/<source[^>]*>([\s\S]*?)<\/source>/i);
    const source = sm ? decode(sm[1]) : src;
    const last = Math.max(link.lastIndexOf('http://'), link.lastIndexOf('https://'));
    if (last > 0) return null;
    if (!title || !/^https?:\/\//i.test(link) || !ts || Number.isNaN(ts)) return null;
    return { t: title, u: link, src: source || src, at: ts };
  }).filter(Boolean);
}

async function get(u, timeout = 12000) {
  try {
    const r = await fetch(u, {
      signal: AbortSignal.timeout(timeout),
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; TeldNewsBot/1.0)' },
      redirect: 'follow'
    });
    if (!r.ok) return null;
    return await r.text();
  } catch { return null; }
}

const normKey = t => t.replace(/\s+/g, '').slice(0, 42);
const hot = x => {
  const s = x.src || '';
  const base = /人民网|新华网|中新网|央视|中国政府网|国家能源局|经济参考报|人民日报/.test(s) ? 80
    : /新浪|东方财富|腾讯|证券|储能网|中国能源报|北极星/.test(s) ? 68 : 60;
  return base + Math.max(0, 20 - Math.min(20, (Date.now() - x.at) / DAY * 0.6));
};

let old = { headline: [], industry: [] };
try { old = JSON.parse(fs.readFileSync(OUT, 'utf8')); } catch {}
const oldHead = Array.isArray(old.headline) ? old.headline : [];
const oldInd = Array.isArray(old.industry) ? old.industry : [];

const results = await Promise.all(FEEDS.map(async f => {
  const xml = await get(f.u);
  if (!xml) return { f, items: [], ok: false };
  const items = parseRSS(xml, f.n.replace(/^Google·|^Bing·/, ''));
  return { f, items, ok: items.length > 0 };
}));

const okSources = results.filter(r => r.ok).map(r => r.f.n);
const fresh = [];
for (const r of results) for (const x of r.items) {
  if (Date.now() - x.at > KEEP_DAYS * DAY || x.at > Date.now() + DAY) continue; // 丢掉过旧/未来时间
  fresh.push({ ...x, g: r.f.g });
}
console.log(`[源] 成功 ${okSources.length}/${FEEDS.length} 个；抓到 ${fresh.length} 条近 ${KEEP_DAYS} 天条目`);
if (okSources.length) console.log('[源] 成功列表:', okSources.slice(0, 8).join(' | '));

if (fresh.length < 5) {
  console.warn('[保护] 本次有效条目不足 5 条，保留原有 news.json 不覆盖，避免把数据冲空。');
  process.exit(0);
}

function merge(group) {
  const pool = [
    ...fresh.filter(x => group === 'ind' ? (x.g === 'ind' || IND_KW.test(x.t)) : (x.g === 'head' && !IND_KW.test(x.t))),
    ...(group === 'ind' ? oldInd : oldHead).filter(x => /^https?:\/\//i.test(String(x.u || x.link || ''))).map(x => ({ ...x, at: Number(x.at) || Date.parse(x.date) || 0 }))
  ];
  const seen = new Set(), out = [];
  for (const x of pool) {
    if (!x.t || !x.at) continue;
    const k = normKey(x.t);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ t: x.t, u: x.u || x.link || '', src: x.src || '资讯源', at: x.at, hot: Math.round(hot(x)) });
  }
  return out;
}

let industry = merge('ind').sort((a, b) => b.at - a.at).slice(0, MAX_INDUSTRY);
let headline = merge('head').sort((a, b) => (b.hot - a.hot) || (b.at - a.at)).slice(0, MAX_HEADLINE);

if (!industry.length) {
  industry = fresh.filter(x => IND_KW.test(x.t)).slice(0, MAX_INDUSTRY);
}

const dateStr = ts => {
  const d = new Date(ts + 8 * 3600000); // 统一按北京时间输出日期
  return d.toISOString().slice(0, 10);
};
const payload = {
  generatedAt: new Date().toISOString(),
  sources: okSources,
  counts: { headline: headline.length, industry: industry.length },
  headline: headline.map(x => ({ t: x.t, u: x.u, src: x.src, date: dateStr(x.at), hot: x.hot })),
  industry: industry.map(x => ({ t: x.t, u: x.u, src: x.src, date: dateStr(x.at) }))
};

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(payload, null, 2) + '\n', 'utf8');
const today = dateStr(Date.now());
console.log(`[完成] headline ${headline.length} 条 / industry ${industry.length} 条`);
console.log(`[完成] 其中 ${today} 当天：头条 ${headline.filter(x => dateStr(x.at) === today).length} 条 / 行业 ${industry.filter(x => dateStr(x.at) === today).length} 条`);
