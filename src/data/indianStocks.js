/**
 * Verified catalog of liquid Indian equities listed on NSE & BSE.
 * Contains metadata only (symbol, company name, sector, BSE scrip code,
 * and Moneycontrol API ID). All live prices, changes, volume, and historical
 * OHLCV candles are fetched from live market feeds.
 */

export const INDIAN_INDICES = [
  {
    id: 'NIFTY50',
    name: 'NIFTY 50',
    exchange: 'NSE',
    yahooSymbol: '^NSEI',
    mcIndexId: 'in%3BNSX',
    shortDesc: 'NSE Benchmark Index',
  },
  {
    id: 'SENSEX',
    name: 'SENSEX',
    exchange: 'BSE',
    yahooSymbol: '^BSESN',
    mcIndexId: 'in%3BSEN',
    shortDesc: 'BSE 30 Benchmark Index',
  },
];

export const INDIAN_STOCKS = [
  { symbol: 'RELIANCE', name: 'Reliance Industries Ltd', sector: 'Energy & Telecom', bseCode: '500325', mcId: 'RI' },
  { symbol: 'TCS', name: 'Tata Consultancy Services Ltd', sector: 'IT Services', bseCode: '532540', mcId: 'TCS' },
  { symbol: 'HDFCBANK', name: 'HDFC Bank Ltd', sector: 'Banking', bseCode: '500180', mcId: 'HDF01' },
  { symbol: 'ICICIBANK', name: 'ICICI Bank Ltd', sector: 'Banking', bseCode: '532174', mcId: 'ICI02' },
  { symbol: 'INFY', name: 'Infosys Ltd', sector: 'IT Services', bseCode: '500209', mcId: 'IT' },
  { symbol: 'SBIN', name: 'State Bank of India', sector: 'PSU Banking', bseCode: '500112', mcId: 'SBI' },
  { symbol: 'BHARTIARTL', name: 'Bharti Airtel Ltd', sector: 'Telecom', bseCode: '532454', mcId: 'BTV' },
  { symbol: 'ITC', name: 'ITC Ltd', sector: 'FMCG', bseCode: '500875', mcId: 'ITC' },
  { symbol: 'LT', name: 'Larsen & Toubro Ltd', sector: 'Infrastructure', bseCode: '500510', mcId: 'LT' },
  { symbol: 'HINDUNILVR', name: 'Hindustan Unilever Ltd', sector: 'FMCG', bseCode: '500696', mcId: 'HL' },
  { symbol: 'AXISBANK', name: 'Axis Bank Ltd', sector: 'Banking', bseCode: '532215', mcId: 'UTI10' },
  { symbol: 'KOTAKBANK', name: 'Kotak Mahindra Bank Ltd', sector: 'Banking', bseCode: '500247', mcId: 'KMF' },
  { symbol: 'BAJFINANCE', name: 'Bajaj Finance Ltd', sector: 'Financial Services', bseCode: '500034', mcId: 'BAF' },
  { symbol: 'MARUTI', name: 'Maruti Suzuki India Ltd', sector: 'Automobiles', bseCode: '532500', mcId: 'MU01' },
  { symbol: 'M&M', name: 'Mahindra & Mahindra Ltd', sector: 'Automobiles', bseCode: '500520', mcId: 'MM' },
  { symbol: 'SUNPHARMA', name: 'Sun Pharmaceutical Industries', sector: 'Pharma', bseCode: '524715', mcId: 'SPI' },
  { symbol: 'TITAN', name: 'Titan Company Ltd', sector: 'Consumer & Retail', bseCode: '500114', mcId: 'TI01' },
  { symbol: 'ASIANPAINT', name: 'Asian Paints Ltd', sector: 'Paints & Chemicals', bseCode: '500820', mcId: 'API' },
  { symbol: 'NTPC', name: 'NTPC Ltd', sector: 'Power & Utilities', bseCode: '532555', mcId: 'NTP' },
  { symbol: 'POWERGRID', name: 'Power Grid Corp of India', sector: 'Power & Utilities', bseCode: '532898', mcId: 'PGC' },
  { symbol: 'ONGC', name: 'Oil & Natural Gas Corp', sector: 'Energy', bseCode: '500312', mcId: 'ONG' },
  { symbol: 'COALINDIA', name: 'Coal India Ltd', sector: 'Mining & Energy', bseCode: '533278', mcId: 'CI29' },
  { symbol: 'TATASTEEL', name: 'Tata Steel Ltd', sector: 'Metals', bseCode: '500470', mcId: 'TIS' },
  { symbol: 'JSWSTEEL', name: 'JSW Steel Ltd', sector: 'Metals', bseCode: '500228', mcId: 'JVS' },
  { symbol: 'HINDALCO', name: 'Hindalco Industries Ltd', sector: 'Metals', bseCode: '500440', mcId: 'H' },
  { symbol: 'HCLTECH', name: 'HCL Technologies Ltd', sector: 'IT Services', bseCode: '532281', mcId: 'HCL02' },
  { symbol: 'WIPRO', name: 'Wipro Ltd', sector: 'IT Services', bseCode: '507685', mcId: 'W' },
  { symbol: 'TECHM', name: 'Tech Mahindra Ltd', sector: 'IT Services', bseCode: '532755', mcId: 'TM4' },
  { symbol: 'ULTRACEMCO', name: 'UltraTech Cement Ltd', sector: 'Cement', bseCode: '532538', mcId: 'UTC' },
  { symbol: 'ADANIENT', name: 'Adani Enterprises Ltd', sector: 'Conglomerate', bseCode: '512599', mcId: 'AE01' },
  { symbol: 'ADANIPORTS', name: 'Adani Ports & SEZ Ltd', sector: 'Logistics & Ports', bseCode: '532921', mcId: 'MPS' },
  { symbol: 'BAJAJ-AUTO', name: 'Bajaj Auto Ltd', sector: 'Automobiles', bseCode: '532977', mcId: 'BA06' },
  { symbol: 'EICHERMOT', name: 'Eicher Motors Ltd', sector: 'Automobiles', bseCode: '505200', mcId: 'EM' },
  { symbol: 'DRREDDY', name: 'Dr. Reddys Laboratories Ltd', sector: 'Pharma', bseCode: '500124', mcId: 'DRL' },
  { symbol: 'CIPLA', name: 'Cipla Ltd', sector: 'Pharma', bseCode: '500087', mcId: 'C' },
  { symbol: 'NESTLEIND', name: 'Nestle India Ltd', sector: 'FMCG', bseCode: '500790', mcId: 'NI' },
  { symbol: 'BRITANNIA', name: 'Britannia Industries Ltd', sector: 'FMCG', bseCode: '500825', mcId: 'BI' },
  { symbol: 'BEL', name: 'Bharat Electronics Ltd', sector: 'Defence & PSU', bseCode: '500049', mcId: 'BE03' },
  { symbol: 'HAL', name: 'Hindustan Aeronautics Ltd', sector: 'Defence & PSU', bseCode: '541154', mcId: 'HAL' },
  { symbol: 'TRENT', name: 'Trent Ltd', sector: 'Retail', bseCode: '500251', mcId: 'L' },
  { symbol: 'INDIGO', name: 'InterGlobe Aviation Ltd', sector: 'Aviation', bseCode: '539448', mcId: 'IA05' },
  { symbol: 'IRCTC', name: 'IRCTC Ltd', sector: 'Travel & PSU', bseCode: '542830', mcId: 'IRC' },
  { symbol: 'JIOFIN', name: 'Jio Financial Services Ltd', sector: 'Financial Services', bseCode: '543940', mcId: 'JFS' },
  { symbol: 'TATAPOWER', name: 'Tata Power Company Ltd', sector: 'Power & Green Energy', bseCode: '500400', mcId: 'TPC' },
  { symbol: 'PNB', name: 'Punjab National Bank', sector: 'PSU Banking', bseCode: '532461', mcId: 'PNB05' },
  { symbol: 'BANKBARODA', name: 'Bank of Baroda', sector: 'PSU Banking', bseCode: '532134', mcId: 'BOB' },
  { symbol: 'VEDL', name: 'Vedanta Ltd', sector: 'Metals & Mining', bseCode: '500295', mcId: 'SG' },
  { symbol: 'DLF', name: 'DLF Ltd', sector: 'Real Estate', bseCode: '532868', mcId: 'D04' },
  { symbol: 'NHPC', name: 'NHPC Ltd', sector: 'Power & Utilities', bseCode: '533098', mcId: '' },
];

// Core liquid symbols scanned for Market Overview, Automated Scanner & Daily Intraday Picks
// (includes blue-chips plus liquid stocks under ₹500)
export const MARKET_SCAN_SYMBOLS = Array.from(
  new Set([
    ...INDIAN_STOCKS.slice(0, 20).map((s) => s.symbol),
    'ONGC',
    'COALINDIA',
    'TATASTEEL',
    'WIPRO',
    'BEL',
    'JIOFIN',
    'TATAPOWER',
    'PNB',
    'BANKBARODA',
    'VEDL',
    'NHPC',
  ])
);

export function toExchangeSymbol(symbol, exchange = 'NSE') {
  const clean = String(symbol || '')
    .trim()
    .toUpperCase()
    .replace(/\.(NS|BO)$/i, '');
  if (!clean) return '';
  if (clean.startsWith('^')) return clean;
  return `${clean}.${exchange === 'BSE' ? 'BO' : 'NS'}`;
}

export function stripExchangeSuffix(yahooSymbol) {
  return String(yahooSymbol || '')
    .trim()
    .toUpperCase()
    .replace(/\.(NS|BO)$/i, '');
}

export function findStockMeta(symbol) {
  const clean = stripExchangeSuffix(symbol);
  return (
    INDIAN_STOCKS.find((s) => s.symbol === clean || s.bseCode === clean) || {
      symbol: clean,
      name: clean,
      sector: 'Indian Equity',
      bseCode: '',
      mcId: '',
    }
  );
}
