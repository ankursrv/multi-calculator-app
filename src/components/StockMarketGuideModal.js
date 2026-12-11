import React, { useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors } from '../theme/colors';
import { HIT_SLOP } from '../theme/touch';
import DrawerSlideModal from './DrawerSlideModal';

const SECTION_CHIPS = [
  { id: 'all', label: 'All Screens' },
  { id: 'topbar', label: 'Top Bar' },
  { id: 'overview', label: 'Overview' },
  { id: 'search', label: 'Search' },
  { id: 'analysis', label: 'AI Analysis' },
  { id: 'scanner', label: 'Scanner' },
  { id: 'risk', label: 'Risk Lab' },
  { id: 'portfolio', label: 'Portfolio & Funds' },
  { id: 'steps', label: 'How to Use' },
];

const SIGNAL_CHIPS = [
  { label: 'STRONG BUY', bg: 'rgba(16, 185, 129, 0.20)', border: '#10B981', text: '#34D399' },
  { label: 'BUY', bg: 'rgba(52, 211, 153, 0.14)', border: '#34D399', text: '#6EE7B7' },
  { label: 'HOLD', bg: 'rgba(56, 189, 248, 0.14)', border: '#38BDF8', text: '#7DD3FC' },
  { label: 'WAIT', bg: 'rgba(245, 158, 11, 0.16)', border: '#F59E0B', text: '#FCD34D' },
  { label: 'SELL', bg: 'rgba(251, 146, 60, 0.16)', border: '#FB923C', text: '#FDBA74' },
  { label: 'STRONG SELL', bg: 'rgba(239, 68, 68, 0.20)', border: '#EF4444', text: '#FCA5A5' },
];

function BulletItem({ title, desc }) {
  return (
    <View style={styles.bulletRow}>
      <Text style={styles.bulletDot}>•</Text>
      <Text style={styles.bulletText}>
        {title ? <Text style={styles.boldLabel}>{title}: </Text> : null}
        {desc}
      </Text>
    </View>
  );
}

function NumberedBlock({ num, title, children }) {
  return (
    <View style={styles.subBlock}>
      <View style={styles.subHeaderRow}>
        <View style={styles.numBadge}>
          <Text style={styles.numBadgeText}>{num}</Text>
        </View>
        <Text style={styles.subTitle}>{title}</Text>
      </View>
      <View style={styles.subBody}>{children}</View>
    </View>
  );
}

function GuideSectionCard({ icon, accent = '#34D399', tag, title, children }) {
  return (
    <View style={styles.sectionCard}>
      <View style={styles.sectionHeader}>
        <View style={[styles.sectionIconBox, { backgroundColor: `${accent}20`, borderColor: `${accent}44` }]}>
          <MaterialCommunityIcons name={icon} size={18} color={accent} />
        </View>
        <View style={{ flex: 1 }}>
          {tag ? <Text style={[styles.sectionTag, { color: accent }]}>{tag}</Text> : null}
          <Text style={styles.sectionTitle}>{title}</Text>
        </View>
      </View>
      <View style={styles.sectionDivider} />
      {children}
    </View>
  );
}

export default function StockMarketGuideModal({
  visible,
  onClose,
  disableBackHandler = false,
  layerIndex = 0,
  activationKey = 0,
}) {
  const insets = useSafeAreaInsets();
  const [filter, setFilter] = useState('all');

  const showSection = (id) => filter === 'all' || filter === id;

  return (
    <DrawerSlideModal
      visible={visible}
      onClose={onClose}
      disableBackHandler={disableBackHandler}
      layerIndex={layerIndex}
      activationKey={activationKey}
    >
      <View style={[styles.root, { paddingTop: insets.top }]}>
        {/* Sticky Header */}
        <LinearGradient
          colors={['#0B1220', '#0B1F1A', '#05261B']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0.9 }}
          style={styles.header}
        >
          <TouchableOpacity
            onPress={onClose}
            style={styles.backBtn}
            hitSlop={HIT_SLOP}
            activeOpacity={0.75}
          >
            <Ionicons name="arrow-back" size={20} color="#34D399" />
          </TouchableOpacity>

          <LinearGradient
            colors={['#34D399', '#059669']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.logoBadge}
          >
            <MaterialCommunityIcons name="book-open-page-variant" size={20} color="#FFFFFF" />
          </LinearGradient>

          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle} numberOfLines={1}>
              Stock Market User Guide
            </Text>
            <Text style={styles.headerSub} numberOfLines={1}>
              Screen-by-Screen Details &amp; Step-by-Step Usage
            </Text>
          </View>

          <TouchableOpacity
            onPress={onClose}
            style={styles.backBtn}
            hitSlop={HIT_SLOP}
            activeOpacity={0.75}
          >
            <Ionicons name="close" size={20} color="#94A3B8" />
          </TouchableOpacity>
        </LinearGradient>

        {/* Quick Section Filter Bar */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.chipScroll}
          contentContainerStyle={styles.chipRow}
        >
          {SECTION_CHIPS.map((c) => {
            const active = filter === c.id;
            return (
              <TouchableOpacity
                key={c.id}
                style={[styles.chip, active && styles.chipActive]}
                onPress={() => setFilter(c.id)}
                activeOpacity={0.8}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>
                  {c.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: Math.max(insets.bottom + 24, 36) },
          ]}
          showsVerticalScrollIndicator={false}
        >
          {/* SCREEN 0 */}
          {showSection('topbar') && (
            <>
              <GuideSectionCard
                icon="home-variant-outline"
                accent="#34D399"
                tag="SCREEN 0"
                title="Home Screen → Stock Market Entry"
              >
                <BulletItem
                  desc='App open karne par Home Screen ke cards list me neeche emerald-teal glow ke saath "Stock Market" card dikhta hai.'
                />
                <BulletItem
                  desc="Is par tap karte hi Stock Market module open hota hai (Android Back button ya Home tab se kabhi bhi wapas aa sakte hain)."
                />
              </GuideSectionCard>

              {/* TOP BAR */}
              <GuideSectionCard
                icon="tune-variant"
                accent="#38BDF8"
                tag="FIXED CONTROLS"
                title="Top Bar & Navigation (Har Tab par Fixed)"
              >
                <Text style={styles.introNote}>
                  Screen ke sabse upar 3 main controls rehte hain:
                </Text>
                <NumberedBlock num="1" title="Header (ScreenHeader)">
                  <BulletItem
                    title="Left Menu Icon (☰)"
                    desc="Side Drawer kholta hai (jahan se English / Hindi language aur ye Guide khulti hai)."
                  />
                  <BulletItem
                    title="Title"
                    desc="Stock Market + subtitle (NSE & BSE · AI Analysis & Risk Planner)."
                  />
                  <BulletItem
                    title="Right Refresh Icon (↻)"
                    desc="Pure market data (Indices, Movers, Scanner aur current stock analysis) ko live reload karta hai."
                  />
                </NumberedBlock>

                <NumberedBlock num="2" title="Exchange Switch + Live Market Status Row">
                  <BulletItem
                    title="NSE / BSE Toggle"
                    desc="Tap karke poora module NSE ya BSE feed par switch kar sakte hain."
                  />
                  <BulletItem
                    title="Market Status Pill (IST)"
                    desc="MARKET OPEN (Mon–Fri, 09:15 – 15:30 IST, Green dot), PRE-OPEN SESSION (09:00 – 09:15 IST, Amber dot), ya MARKET CLOSED / CLOSED · WEEKEND (Grey dot)."
                  />
                </NumberedBlock>

                <NumberedBlock num="3" title="5-Tab Navigation Bar">
                  <BulletItem desc="Overview | Search | AI Analysis | Scanner | Risk Lab" />
                </NumberedBlock>
              </GuideSectionCard>
            </>
          )}

          {/* SCREEN 1: OVERVIEW */}
          {showSection('overview') && (
            <GuideSectionCard
              icon="view-dashboard-outline"
              accent="#10B981"
              tag="SCREEN 1"
              title="Overview Tab (Market ka Live Haal)"
            >
              <Text style={styles.introNote}>
                Yeh aapka live market dashboard hai. Upar se neeche ye 5 sections dikhte hain:
              </Text>
              <NumberedBlock num="1" title="Session Line & Snapshot Tag">
                <BulletItem desc="Left me IST timing (Live NSE & BSE session ya Last close session)." />
                <BulletItem desc='Agar internet off ho aur purana data dikh raha ho, to right me "Cached Snapshot" yellow tag dikhega.' />
              </NumberedBlock>

              <NumberedBlock num="2" title="NIFTY 50 & SENSEX Cards">
                <BulletItem desc="Dono benchmark indices ka Live Level, Point Change, aur % Change (Green = up, Red = down)." />
              </NumberedBlock>

              <NumberedBlock num="3" title="Market Trends (Advances / Declines Breadth Bar)">
                <BulletItem desc="Green-Red bar dikhata hai ki kitne stocks upar hain (▲ Advances), kitne flat (• Unchanged), aur kitne neeche (▼ Declines)." />
                <BulletItem desc="Right pill me overall market tone dikhta hai (Bullish Breadth, Bearish Pressure, Sideways / Mixed)." />
              </NumberedBlock>

              <NumberedBlock num="4" title="Your Watchlist (Quick Strip)">
                <BulletItem desc="Aapke starred stocks ki horizontal list live CMP aur % change ke saath. Tap karke seedha AI Analysis kholein ya Manage se edit karein." />
              </NumberedBlock>

              <NumberedBlock num="5" title="Top Gainers / Top Losers / Most Active Switch">
                <BulletItem title="Top Gainers" desc="Aaj sabse zyada badhne wale stocks." />
                <BulletItem title="Top Losers" desc="Aaj sabse zyada girne wale stocks." />
                <BulletItem title="Most Active" desc="Volume × Price ke hisaab se sabse zyada traded stocks." />
                <BulletItem desc="Har row par Symbol, Exchange, Company Name, Volume (Vol), Live Price, aur % Change badge hota hai. Tap karte hi AI Analysis khulta hai." />
              </NumberedBlock>
            </GuideSectionCard>
          )}

          {/* SCREEN 2: SEARCH */}
          {showSection('search') && (
            <GuideSectionCard
              icon="magnify"
              accent="#A78BFA"
              tag="SCREEN 2"
              title="Search Tab (Stock Khojna & Watchlist)"
            >
              <NumberedBlock num="1" title="Search Box">
                <BulletItem desc="Stock ka Name (e.g. Reliance), NSE Symbol (TCS), Sector (Banking), ya BSE Code (500325) type karein. Live suggestions aate hain." />
              </NumberedBlock>

              <NumberedBlock num="2" title="Filter Chips (All Stocks vs Watchlist)">
                <BulletItem desc="Saare NSE/BSE stocks dekhne hain ya sirf apne starred Watchlist stocks, ek tap me switch karein." />
              </NumberedBlock>

              <NumberedBlock num="3" title="Stock Cards & Star Button">
                <BulletItem title="Left" desc="Symbol, Exchange (NSE/BSE), BSE:code tag, Company Name, Sector." />
                <BulletItem title="Right" desc="Live Price & % Change (agar loaded ho), Analyze →, aur Star (★ / ☆) button." />
                <BulletItem desc="Star dabane se stock aapki personal Watchlist me save hota hai. Card par tap karne se AI Analysis open hota hai." />
              </NumberedBlock>
            </GuideSectionCard>
          )}

          {/* SCREEN 3: AI ANALYSIS */}
          {showSection('analysis') && (
            <GuideSectionCard
              icon="robot-outline"
              accent="#F59E0B"
              tag="SCREEN 3"
              title="AI Analysis Tab (Core AI Trade Decision & Chart)"
            >
              <Text style={styles.introNote}>
                Yahan ek stock ka poora technical post-mortem aur trade plan milta hai:
              </Text>

              <NumberedBlock num="1" title="Quick Stock Switcher Strip">
                <BulletItem desc="Upar horizontal chips (RELIANCE, TCS, HDFCBANK, watchlist stocks) se bina Search me gaye turant stock badal sakte hain." />
              </NumberedBlock>

              <NumberedBlock num="2" title="Hero Quote + AI Signal Card">
                <BulletItem desc="Symbol, Exchange, Company Name, Sector & Trend (jaise Strong Uptrend, Range-Bound)." />
                <BulletItem desc="CMP (Current Market Price), Day Change (▲ + / ▼), aur Day High / Day Low." />
                <View style={styles.signalGrid}>
                  {SIGNAL_CHIPS.map((s) => (
                    <View
                      key={s.label}
                      style={[
                        styles.sigMiniPill,
                        { backgroundColor: s.bg, borderColor: s.border },
                      ]}
                    >
                      <Text style={[styles.sigMiniText, { color: s.text }]}>{s.label}</Text>
                    </View>
                  ))}
                </View>
                <BulletItem
                  title="WAIT Signal"
                  desc="Jab indicators confuse hon, RSI overbought/oversold ho, sideways chop ho, ya Risk/Reward < 1.5 ho to AI jabardasti trade nahi deta."
                />
                <BulletItem
                  title="Confidence %"
                  desc="Multi-indicator agreement ke hisaab se calibrated score (kabhi 100% ya guaranteed claim nahi)."
                />
              </NumberedBlock>

              <NumberedBlock num="3" title="Price Action Chart (60 Days)">
                <BulletItem desc="Closing price curve + gradient fill." />
                <BulletItem
                  title="3 Overlay Buttons"
                  desc="EMA (Price + EMA20 Orange + EMA50 Purple), VWAP (20D VWAP Blue), aur BB (Bollinger Bands 20,2)."
                />
                <BulletItem desc="Jab signal WAIT nahi hota, to chart par horizontal dashed lines me T1 (Green) aur SL (Red) bhi dikhte hain." />
              </NumberedBlock>

              <NumberedBlock num="4" title="Smart Trade Plan & Sizing Card">
                <BulletItem title="Entry Range / Trigger Zone" desc="Kis price range me enter karna hai." />
                <BulletItem title="Stop Loss" desc="ATR aur Support/Resistance se nikala gaya risk protection level." />
                <BulletItem title="Target 1 & Target 2" desc="Pehla aur doosra realistic profit booking target." />
                <BulletItem title="R:R Badge (1 : X.XX)" desc="Reward-to-Risk ratio." />
                <BulletItem
                  title="Risk-Synced Sizing Box"
                  desc="Aapke Risk Lab capital/risk% ke hisaab se Suggested Qty, Capital Needed (%), Potential Profit (T1/T2), Potential Loss (SL), aur Validity."
                />
                <BulletItem desc='"Add to Risk Lab Portfolio" button se setup direct Risk Monitor me add ho jaata hai.' />
              </NumberedBlock>

              <NumberedBlock num="5" title="Technical Indicator Matrix (10 Live Boxes)">
                <BulletItem desc="RSI (14), MACD (12,26,9), VWAP (20D), ATR (14), EMA (9/20/50/200), SMA (20/50/200), Bollinger (20,2), Volume Activity (vs 20D Avg), Support (S1/S2 + Pivot), aur Resistance (R1/R2 + 20D H/L)." />
              </NumberedBlock>

              <NumberedBlock num="6" title="Price Action & Analysis Explanation + Disclaimer">
                <BulletItem desc="Candlestick pattern (20-Day Breakout, Engulfing, Hammer, Doji) + exact indicator numbers ke saath bullets. Neeche equity market risk disclaimer rehta hai." />
              </NumberedBlock>
            </GuideSectionCard>
          )}

          {/* SCREEN 4: SCANNER */}
          {showSection('scanner') && (
            <GuideSectionCard
              icon="radar"
              accent="#06B6D4"
              tag="SCREEN 4"
              title="Scanner Tab (Automated NSE/BSE Screener)"
            >
              <Text style={styles.introNote}>
                AI poore liquid NSE/BSE stock universe ko scan karke best setups rank karta hai:
              </Text>
              <NumberedBlock num="1" title="8 Filter Chips (Horizontal Scroll)">
                <BulletItem title="All Ranked" desc="Sabse strong signals sabse upar (STRONG BUY → BUY → HOLD → WAIT → SELL)." />
                <BulletItem title="Bullish Trends" desc="Price > EMA20 > EMA50 aur positive score." />
                <BulletItem title="Breakouts" desc="20-day high breakout ya Bollinger squeeze breakout." />
                <BulletItem title="Unusual Volume" desc="Volume >= 1.35x 20-day average." />
                <BulletItem title="Momentum" desc="RSI 52–70 + positive MACD histogram." />
                <BulletItem title="MA Crossovers" desc="Fresh EMA9/20, EMA20/50 ya MACD bullish crossover." />
                <BulletItem title="S/R Breakouts" desc="Key resistance/support breakout stocks." />
                <BulletItem title="High R:R" desc="Risk/Reward >= 1.8 wale BUY setups." />
              </NumberedBlock>

              <NumberedBlock num="2" title="Ranked Scanner Cards">
                <BulletItem desc="Rank (#1, #2...), Symbol & Exchange, Signal Pill, CMP & % Change, RSI, T1, SL, aur pattern tags dikhte hain. Tap karke AI Analysis kholein." />
              </NumberedBlock>
            </GuideSectionCard>
          )}

          {/* SCREEN 5: RISK LAB */}
          {showSection('risk') && (
            <GuideSectionCard
              icon="shield-check-outline"
              accent="#34D399"
              tag="SCREEN 5"
              title="Risk Lab Tab (Capital & Risk Management)"
            >
              <NumberedBlock num="1" title="Capital & Risk Parameters + Max Daily Loss Guard">
                <BulletItem desc="Trading Capital (₹), Risk / Trade (%), Max Daily Loss (%), Max Portfolio Risk (%) set karein — yeh AI Analysis ke Suggested Qty se linked rehta hai." />
                <BulletItem desc="Summary dikhata hai: Max Risk / Trade (₹), Max Daily Loss Limit (₹), aur Stop-Out Trades / Day (kitne SL hit hone par trading rokni hai)." />
              </NumberedBlock>

              <NumberedBlock num="2" title="Position Size Calculator">
                <BulletItem desc="Entry Price (₹) aur Stop Loss (₹) daal kar Optimal Qty (Shares), Capital Used (₹ & %), aur Exact Risk Amount (₹) nikaalein." />
              </NumberedBlock>

              <NumberedBlock num="3" title="Stop Loss Calculator">
                <BulletItem desc="BUY / SELL toggle ke saath 3 methods: % Risk, ATR Multi (stock ke ATR × multiplier se), aur Max ₹ Loss." />
              </NumberedBlock>

              <NumberedBlock num="4" title="Risk / Reward Calculator">
                <BulletItem desc="Entry, Stop Loss, Target 1, Target 2, Quantity daal kar R:R (T1/T2), Est. Profit/Loss (₹), aur Breakeven Win % dekhein." />
              </NumberedBlock>

              <NumberedBlock num="5" title="Portfolio Risk & Exposure Monitor">
                <BulletItem desc="Tracked positions ka Total Exposure (₹ & %), Open Capital at Risk (Heat %), aur Remaining Risk Cap dikhata hai. Trash icon (🗑️) se position hata sakte hain." />
              </NumberedBlock>
            </GuideSectionCard>
          )}

          {/* RISK LAB EXAMPLE: HDFCBANK */}
          {showSection('risk') && (
            <GuideSectionCard
              icon="calculator-variant"
              accent="#F59E0B"
              tag="EXAMPLE · HDFCBANK"
              title="HDFCBANK se Risk Lab Step-by-Step Kaise Use Karein?"
            >
              <Text style={styles.introNote}>
                Example numbers ke saath samjhein (app mein live CMP aur ATR auto-sync hote hain):
              </Text>

              <NumberedBlock num="0" title="Pehle HDFCBANK Select Karein">
                <BulletItem desc="Stock Market screen par Search ya AI Analysis tab mein HDFCBANK kholein. Isse live price (CMP), ATR, Stop Loss aur Targets Risk Lab mein placeholder ke roop mein auto-sync ho jaate hain. Ab Risk Lab tab par tap karein." />
              </NumberedBlock>

              <NumberedBlock num="1" title="Capital & Risk Parameters Set Karein">
                <BulletItem title="Trading Capital (₹)" desc="100000 (₹1,00,000)" />
                <BulletItem title="Risk / Trade (%)" desc="1.0 → Ek trade mein max loss ₹1,000" />
                <BulletItem title="Max Daily Loss (%)" desc="3.0 → Max Daily Loss Limit: ₹3,000 (Stop-Out Trades / Day: 3 Losses — din mein 3 SL hit ho jayein to aage trade na karein)" />
                <BulletItem title="Max Portfolio Risk (%)" desc="6.0 (saare open trades ka total risk ₹6,000 se zyada na ho)" />
              </NumberedBlock>

              <NumberedBlock num="2" title="Position Size Calculator (Kitne Shares Buy Karein?)">
                <BulletItem title="Inputs" desc="Entry Price (₹) = 1700, Stop Loss (₹) = 1600 (per-share risk = ₹100)" />
                <BulletItem title="Optimal Qty" desc="10 Shares (₹1,000 risk budget ÷ ₹100 per-share risk)" />
                <BulletItem title="Capital Used" desc="₹17,000 (17%) · Risk Amount: ₹1,000 (single stock max 25% capital cap ke andar)" />
              </NumberedBlock>

              <NumberedBlock num="3" title="Stop Loss Calculator (Sahi SL Price Nikalein)">
                <BulletItem title="% Risk" desc="BUY side par Entry = 1700, Risk (%) = 2 → Calculated Stop Loss = ₹1,666.00 (Distance: ₹34.00 / 2%)" />
                <BulletItem title="ATR Multi" desc="HDFCBANK ke live daily ATR ko multiplier (e.g. 1.5) se multiply karke SL nikaalta hai" />
                <BulletItem title="Max ₹ Loss" desc="Max loss (e.g. ₹1,000) ÷ quantity ke hisaab se exact SL distance calculate karta hai" />
              </NumberedBlock>

              <NumberedBlock num="4" title="Risk / Reward Calculator (Trade Lene Layak Hai ya Nahi?)">
                <BulletItem title="Inputs" desc="Entry = 1700, Stop Loss = 1600, Target 1 = 1900, Target 2 = 2000, Quantity = 10" />
                <BulletItem title="R:R (T1 / T2)" desc="1:2 / 1:3 (R:R >= 1.5 hone par green — achha setup)" />
                <BulletItem title="Est. Profit / Loss" desc="+₹2,000 / -₹1,000 · Breakeven Win%: 33.33% (10 mein se 4 trades sahi gayin to bhi profit)" />
              </NumberedBlock>

              <NumberedBlock num="5" title="Portfolio Monitor & Trade Order Execution">
                <BulletItem title="Add to Risk Lab Portfolio" desc="AI Analysis tab mein Smart Trade Plan ke neeche button daba kar HDFCBANK track karein — yahan Heat %, Total Exposure, aur Remaining Risk Cap dikhega." />
                <BulletItem title="Trade Order" desc="Risk Lab se nikle Optimal Qty aur Entry/Trigger level ke base par Hamburger (☰) → Trade Order mein jaakar Buy/Sell place karein." />
              </NumberedBlock>
            </GuideSectionCard>
          )}

          {/* PORTFOLIO & FUNDS + STRATEGY TAGS */}
          {showSection('portfolio') && (
            <GuideSectionCard
              icon="chart-pie"
              accent="#34D399"
              tag="SIDE DRAWER"
              title="Portfolio & Multi-Fund Trading"
            >
              <Text style={styles.introNote}>
                Side Drawer (☰) → Portfolio &amp; Funds me jaakar aap alag-alag trading funds bana kar apna portfolio manage kar sakte hain:
              </Text>

              <NumberedBlock num="1" title="Strategy Tags (Create Trading Fund)">
                <BulletItem
                  title="Swing"
                  desc="Short-to-medium term trades (kuch din se lekar kuch hafton tak hold karne wale stocks ke liye)."
                />
                <BulletItem
                  title="Long Term"
                  desc="Lambi avadhi ke investment (mahinon ya saalon tak hold karne wale stocks / bluechip portfolio ke liye)."
                />
                <BulletItem
                  title="Intraday"
                  desc="Same-day buying & selling wale fast trades ko alag track karne ke liye."
                />
                <BulletItem
                  title="Custom"
                  desc="Kisi bhi alag goal ke liye (jaise SIP, Dividend, Smallcap Experiment, Test Capital, etc.)."
                />
              </NumberedBlock>

              <NumberedBlock num="2" title="Optional Capital & Active Fund Trading">
                <BulletItem
                  title="Capital Optional"
                  desc="Fund banate waqt Initial Capital (₹) add kar sakte hain ya 0 / blank chhod kar bina deposit cap ke bhi portfolio track kar sakte hain. Baad me '+ Add Cash' se top-up bhi ho sakta hai."
                />
                <BulletItem
                  title="Set Active Fund"
                  desc="Jis fund ko Active mark karenge, Trade Order me place kiye gaye naye Buy/Sell orders automatically us fund ke Portfolio me track honge."
                />
              </NumberedBlock>
            </GuideSectionCard>
          )}

          {/* PRACTICAL STEP-BY-STEP WORKFLOW */}
          {showSection('steps') && (
            <LinearGradient
              colors={['rgba(16, 185, 129, 0.16)', 'rgba(15, 23, 42, 0.94)']}
              style={styles.workflowCard}
            >
              <View style={styles.sectionHeader}>
                <View style={[styles.sectionIconBox, { backgroundColor: 'rgba(52, 211, 153, 0.2)', borderColor: '#34D399' }]}>
                  <Ionicons name="rocket-outline" size={18} color="#34D399" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.sectionTag, { color: '#34D399' }]}>PRACTICAL WORKFLOW</Text>
                  <Text style={styles.sectionTitle}>Real Life me Step-by-Step Kaise Use Karein?</Text>
                </View>
              </View>
              <View style={styles.sectionDivider} />

              {[
                {
                  step: 'Step 1 (Risk Lab)',
                  text: 'Apna actual Trading Capital (e.g. ₹50,000) aur Risk / Trade (e.g. 1% ya 2%) set karein.',
                },
                {
                  step: 'Step 2 (Overview)',
                  text: 'Check karein NIFTY 50 / SENSEX aur Market Trends bullish hain ya bearish.',
                },
                {
                  step: 'Step 3 (Scanner ya Search)',
                  text: 'Scanner me All Ranked / Breakouts / Momentum check karein, ya Search me apna pasandida stock kholein.',
                },
                {
                  step: 'Step 4 (AI Analysis)',
                  text: 'Signal BUY / STRONG BUY hai ya WAIT check karein. WAIT ho to force trade na karein; BUY ho to Entry, SL, Target 1/2, R:R >= 1.5, aur Suggested Qty dekh kar plan karein.',
                },
                {
                  step: 'Step 5 (Add to Risk Lab)',
                  text: '"Add to Risk Lab Portfolio" dabakar position track karein taaki total Portfolio Heat % limit ke andar rahe.',
                },
              ].map((s, idx) => (
                <View key={idx} style={styles.stepRow}>
                  <View style={styles.stepPill}>
                    <Text style={styles.stepPillText}>{idx + 1}</Text>
                  </View>
                  <Text style={styles.stepText}>
                    <Text style={styles.boldLabel}>{s.step}: </Text>
                    {s.text}
                  </Text>
                </View>
              ))}
            </LinearGradient>
          )}
        </ScrollView>
      </View>
    </DrawerSlideModal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: Colors.bgDark,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: Colors.cardBorder,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: 'rgba(30, 41, 59, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoBadge: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.22)',
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  headerSub: {
    fontSize: 11,
    fontWeight: '600',
    color: '#6EE7B7',
    marginTop: 1,
  },
  chipScroll: {
    maxHeight: 46,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(148, 163, 184, 0.16)',
  },
  chipRow: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    gap: 8,
    alignItems: 'center',
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 10,
    backgroundColor: Colors.bgSecondary,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
  },
  chipActive: {
    backgroundColor: '#34D399',
    borderColor: '#34D399',
  },
  chipText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#94A3B8',
  },
  chipTextActive: {
    color: '#030712',
    fontWeight: '800',
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 14,
    paddingTop: 14,
    gap: 14,
  },
  sectionCard: {
    backgroundColor: Colors.bgSecondary,
    borderRadius: 18,
    padding: 14,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  sectionIconBox: {
    width: 36,
    height: 36,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  sectionTag: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#FFFFFF',
    marginTop: 1,
  },
  sectionDivider: {
    height: 1,
    backgroundColor: 'rgba(148, 163, 184, 0.14)',
    marginVertical: 10,
  },
  introNote: {
    fontSize: 12,
    color: '#CBD5E1',
    marginBottom: 8,
    lineHeight: 17,
  },
  subBlock: {
    marginTop: 8,
  },
  subHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 4,
  },
  numBadge: {
    width: 20,
    height: 20,
    borderRadius: 6,
    backgroundColor: 'rgba(16, 185, 129, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(52, 211, 153, 0.4)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  numBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#34D399',
  },
  subTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#F8FAFC',
    flex: 1,
  },
  subBody: {
    paddingLeft: 6,
    gap: 4,
  },
  bulletRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 7,
    marginBottom: 2,
  },
  bulletDot: {
    color: '#34D399',
    fontSize: 13,
    fontWeight: '900',
    lineHeight: 18,
  },
  bulletText: {
    flex: 1,
    fontSize: 12,
    color: '#CBD5E1',
    lineHeight: 18,
  },
  boldLabel: {
    fontWeight: '800',
    color: '#F8FAFC',
  },
  signalGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginVertical: 6,
  },
  sigMiniPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 7,
    borderWidth: 1,
  },
  sigMiniText: {
    fontSize: 10,
    fontWeight: '800',
  },
  workflowCard: {
    borderRadius: 18,
    padding: 14,
    borderWidth: 1,
    borderColor: 'rgba(52, 211, 153, 0.4)',
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    marginBottom: 9,
  },
  stepPill: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#34D399',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  stepPillText: {
    fontSize: 12,
    fontWeight: '900',
    color: '#030712',
  },
  stepText: {
    flex: 1,
    fontSize: 12.2,
    color: '#E2E8F0',
    lineHeight: 18,
  },
});
