import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(__dirname, '..', 'news.json');
const DAY = 86400000;
const KEEP_DAYS = 4;          // 只保留最近 4 天的新闻
const MAX_INDUSTRY = 30;
const MAX_HEADLINE = 20;

const IND_KW = /充电桩|充电站|充电设施|充电基础设施|充电网络|充电网|充电运营|充电运营商|充电模块|充电枪|充电堆|充电终端|充电量|充电负荷|充电服务|充换电|换电|超充|闪充|兆瓦|液冷|V2G|车网互动|光储充|有序充电|虚拟电厂|补能|新能源车|新能源汽车|电动汽车|整车|动力电池|锂电池|磷酸铁锂|三元锂|固态电池|电池包|电池管理|电池回收|BMS|储能|构网|电驱|电控|三电|功率半导体|IGBT|SiC|碳化硅|特来电|特锐德|星星充电|云快充|小桔充电|新电途|蔚来|宁德时代|比亚迪|华为数字能源|华为乾崑|国家电网|南方电网|充电联盟|CCC|3C认证|碳中和|光伏|风电|绿电|电力市场|电价|电力|电网|用电|发电|电动重卡|重卡|公交电动化|能源互联网|锂电|电芯|碳酸锂|锂矿|电碳|碳市场|渗透率|乘联会|以旧换新/i;
const EXCLUDE_KW = /金价|黄金|A股|股价|航线|钢铁业|楼市|房价|奢侈品|影视|综艺|明星|接受审查调查|被查|落马|纪律审查|监察调查|石油|油价|成品油|燃油|天然气|油气|欧佩克|OPEC|石化|冬供|白色石油|核技术|核能|轮胎|原材料|煤炭|酒后|酒驾|醉驾|驾驶证|驾照|消分|扣分|交管|交通违法|违法|犯罪|诈骗|警方|治安|刑事|拘留|事故|头盔|电动自行车|两轮|三轮|闯红灯|逆行|罚款|通报|整治|查处|违规|失信/i;

const FEEDS = [
  { u: 'https://www.chinanews.com.cn/rss/scroll-news.xml',  n: '中新网·滚动',       kind: 'rss'  },
  { u: 'https://www.chinanews.com.cn/rss/finance.xml',      n: '中新网·财经',       kind: 'rss'  },
  { u: 'https://www.chinanews.com.cn/rss/world.xml',        n: '中新网·国际',       kind: 'rss'  },
  { u: 'https://www.chinanews.com.cn/rss/china.xml',        n: '中新网·国内',       kind: 'rss'  },
  { u: 'https://www.gov.cn/pushinfo/v150203/rss.xml',       n: '中国政府网·政策',   kind: 'rss'  },
  { u: 'https://www.nea.gov.cn/xwzx/index.htm',            n: '国家能源局·要闻',   kind: 'page' },
  { u: 'https://prpq.nea.gov.cn/hyzx/',                   n: '国家能源局·子站',   kind: 'page' },
  { u: 'https://www.news.cn/auto/',                       n: '新华网·汽车',       kind: 'page' },
  { u: 'https://www.news.cn/energy/',                     n: '新华网·能源',       kind: 'page' },
  { u: 'https://www.news.cn/tech/',                       n: '新华网·科技',       kind: 'page' },
  { u: 'https://www.ce.cn/cysc/ny/',                       n: '中国经济网·能源',   kind: 'page' },
  { u: 'https://www.ce.cn/cysc/ny/gdxw/',                  n: '中国经济网·能源快讯', kind: 'page' },
  { u: 'https://www.ce.cn/cysc/newmain/yc/jsxw/',          n: '中国经济网·产经',   kind: 'page' },
  { u: 'https://www.ce.cn/',                               n: '中国经济网·首页',   kind: 'page' },
  { u: 'https://www.ndrc.gov.cn/xwdt/xwfb/',              n: '国家发展改革委',     kind: 'page' }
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

function parseListPage(html, baseUrl, src) {
  const out = [];
  const aRe = /<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  for (const m of html.matchAll(aRe)) {
    const title = decode(m[2]);
    if (title.length < 8) continue;
    let u = '';
    try { u = new URL(m[1], baseUrl).href } catch { continue }
    if (!domestic({ u })) continue;
    const dm = u.match(/(20\d{2})(\d{2})(\d{2})/);
    if (!dm) continue;
    const at = Date.UTC(+dm[1], +dm[2] - 1, +dm[3], 0, 0, 0);
    if (Number.isNaN(at)) continue;
    out.push({ t: title, u, src, at });
  }
  const seen = new Set();
  return out.filter(x => { const k = normKey(x.t); if (seen.has(k)) return false; seen.add(k); return true }).slice(0, 60);
}

const ALLOW_HOST = /(^|\.)(nea\.gov\.cn|gov\.cn|chinanews\.com\.cn|people\.com\.cn|news\.cn|xinhuanet\.com|ce\.cn|cnr\.cn|cctv\.com|cnenergynews\.cn)$/i;
const DENY = /news\.google\.com|google\.com|bing\.com|goo\.gl|bit\.ly|feedproxy|r\.jina\.ai|wv\.video\.qq\.com|mp\.weixin\.qq\.com\/s\?src=|sina\.cn|sina\.com\.cn/i;
const domestic = x => {
  const u = String(x.u || x.link || '');
  try { const o = new URL(u); return /^https?:$/.test(o.protocol) && ALLOW_HOST.test(o.hostname) && !DENY.test(u) }
  catch { return false }
};

const normKey = t => String(t || '').replace(/[\s“”"‘’'·、，,。.：:；;（）()【】\[\]—\-]/g, '').slice(0, 42);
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
  const body = await get(f.u);
  if (!body) return { f, items: [], ok: false };
  const items = f.kind === 'page'
    ? parseListPage(body, f.u, f.n)
    : parseRSS(body, f.n);
  return { f, items, ok: items.length > 0 };
}));

const okSources = results.filter(r => r.ok).map(r => r.f.n);
const fresh = [];
for (const r of results) for (const x of r.items) {
  if (Date.now() - x.at > KEEP_DAYS * DAY || x.at > Date.now() + DAY) continue;
  if (!domestic(x)) continue;
  fresh.push({ ...x, src: x.src || r.f.n });
}
console.log(`[源] 成功 ${okSources.length}/${FEEDS.length} 个；抓到 ${fresh.length} 条近 ${KEEP_DAYS} 天条目`);
if (okSources.length) console.log('[源] 成功列表:', okSources.join(' | '));

if (fresh.length < 5) {
  console.error('[失败] 15 个源里有效条目不足 5 条（源站不可达或拒绝访问），保留原有 news.json 不覆盖；本次任务标记为失败，便于在 Actions 页面一眼看出。');
  process.exit(1);
}

function merge(group) {
  const pool = [
    ...fresh.filter(x => group === 'ind' ? (IND_KW.test(x.t) && !EXCLUDE_KW.test(x.t)) : (!IND_KW.test(x.t) && !EXCLUDE_KW.test(x.t))),
    ...(group === 'ind' ? oldInd : oldHead)
      .filter(x => domestic(x) && (group !== 'ind' || (IND_KW.test(x.t) && !EXCLUDE_KW.test(x.t))))
      .map(x => ({ ...x, at: Number(x.at) || Date.parse(x.date) || 0 }))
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

const dateStr = ts => {
  const d = new Date(ts + 8 * 3600000);
  return d.toISOString().slice(0, 10);
};
const todayStr = dateStr(Date.now());
let industry = merge('ind').filter(domestic).sort((a, b) => b.at - a.at).slice(0, MAX_INDUSTRY);
let headline = merge('head').filter(domestic)
  .sort((a, b) => (Number(dateStr(b.at) === todayStr) - Number(dateStr(a.at) === todayStr)) || (b.hot - a.hot) || (b.at - a.at))
  .slice(0, MAX_HEADLINE);

if (!industry.length) {
  industry = fresh.filter(x => IND_KW.test(x.t) && !EXCLUDE_KW.test(x.t) && domestic(x)).slice(0, MAX_INDUSTRY);
}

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
