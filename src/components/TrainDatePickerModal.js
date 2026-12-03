import React, { useState, useMemo } from 'react';
import {
  StyleSheet,
  View,
  Text,
  Modal,
  TouchableOpacity,
  TouchableWithoutFeedback,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

const MONTH_NAMES_EN = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const MONTH_NAMES_HI = [
  'जनवरी', 'फ़रवरी', 'मार्च', 'अप्रैल', 'मई', 'जून',
  'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर',
];

const DAYS_EN = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const DAYS_HI = ['रवि', 'सोम', 'मंगल', 'बुध', 'गुरु', 'शुक्र', 'शनि'];

/**
 * TrainDatePickerModal
 * Premium themed interactive calendar for selecting train journey dates.
 */
export default function TrainDatePickerModal({
  visible,
  onClose,
  onSelectDate,
  selectedDate, // 'YYYY-MM-DD'
  lang = 'en',
  c,
}) {
  const isHi = lang === 'hi';
  const today = useMemo(() => new Date(), []);

  // Parse currently selected date or default to today
  const initialDate = useMemo(() => {
    if (selectedDate && /^\d{4}-\d{2}-\d{2}$/.test(selectedDate)) {
      const [y, m, d] = selectedDate.split('-').map(Number);
      return new Date(y, m - 1, d);
    }
    return new Date();
  }, [selectedDate]);

  const [viewYear, setViewYear] = useState(initialDate.getFullYear());
  const [viewMonth, setViewMonth] = useState(initialDate.getMonth()); // 0-indexed

  // Format date to 'YYYY-MM-DD'
  const formatDateISO = (d) => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  const todayIso = useMemo(() => formatDateISO(today), [today]);

  const prevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const nextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  // Build calendar matrix for viewMonth & viewYear
  const calendarGrid = useMemo(() => {
    const firstDayIndex = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();

    const cells = [];
    // Leading empty slots
    for (let i = 0; i < firstDayIndex; i++) {
      cells.push({ day: null, key: `empty-${i}` });
    }
    // Days
    for (let d = 1; d <= daysInMonth; d++) {
      const cellDate = new Date(viewYear, viewMonth, d);
      const iso = formatDateISO(cellDate);
      cells.push({
        day: d,
        iso,
        isToday: iso === todayIso,
        isSelected: iso === selectedDate,
        key: `day-${d}`,
      });
    }
    return cells;
  }, [viewYear, viewMonth, selectedDate, todayIso]);

  const handlePickDate = (iso, dayNumber) => {
    const months = isHi ? MONTH_NAMES_HI : MONTH_NAMES_EN;
    let label = `${dayNumber} ${months[viewMonth]}`;
    if (iso === todayIso) {
      label = isHi ? 'आज (Today)' : 'Today';
    } else {
      const yestDate = new Date(today.getTime() - 86400000);
      const tomoDate = new Date(today.getTime() + 86400000);
      if (iso === formatDateISO(yestDate)) {
        label = isHi ? 'कल (Yesterday)' : 'Yesterday';
      } else if (iso === formatDateISO(tomoDate)) {
        label = isHi ? 'कल (Tomorrow)' : 'Tomorrow';
      }
    }
    onSelectDate(iso, label);
    onClose();
  };

  const monthLabel = isHi ? MONTH_NAMES_HI[viewMonth] : MONTH_NAMES_EN[viewMonth];
  const dayHeaders = isHi ? DAYS_HI : DAYS_EN;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <TouchableWithoutFeedback onPress={onClose}>
        <View style={[styles.modalOverlay, { backgroundColor: c.scrim }]}>
          <TouchableWithoutFeedback onPress={() => {}}>
            <View
              style={[
                styles.modalCard,
                {
                  backgroundColor: c.glassStrong,
                  borderColor: c.borderStrong,
                },
              ]}
            >
              {/* Header */}
              <View style={styles.headerRow}>
                <View style={styles.titleWrap}>
                  <Ionicons name="calendar" size={18} color={c.amber} style={{ marginRight: 8 }} />
                  <Text style={[styles.modalTitle, { color: c.text }]}>
                    {isHi ? 'यात्रा की तारीख चुनें' : 'Select Journey Date'}
                  </Text>
                </View>
                <TouchableOpacity onPress={onClose} style={styles.closeBtn} activeOpacity={0.7}>
                  <Ionicons name="close" size={20} color={c.textMuted} />
                </TouchableOpacity>
              </View>

              {/* Month / Year Navigator */}
              <View style={styles.monthNavRow}>
                <TouchableOpacity onPress={prevMonth} style={styles.navArrow} activeOpacity={0.7}>
                  <Ionicons name="chevron-back" size={20} color={c.amber} />
                </TouchableOpacity>

                <Text style={[styles.monthYearText, { color: c.text }]}>
                  {monthLabel} {viewYear}
                </Text>

                <TouchableOpacity onPress={nextMonth} style={styles.navArrow} activeOpacity={0.7}>
                  <Ionicons name="chevron-forward" size={20} color={c.amber} />
                </TouchableOpacity>
              </View>

              {/* Day of Week Headers */}
              <View style={styles.weekHeaderRow}>
                {dayHeaders.map((dh, idx) => (
                  <Text
                    key={idx}
                    style={[
                      styles.weekDayText,
                      { color: idx === 0 ? c.rose : c.textDim },
                    ]}
                  >
                    {dh}
                  </Text>
                ))}
              </View>

              {/* Days Grid */}
              <View style={styles.daysGrid}>
                {calendarGrid.map((item) => {
                  if (!item.day) {
                    return <View key={item.key} style={styles.emptyDayCell} />;
                  }

                  const isSel = item.isSelected;
                  const isTod = item.isToday;

                  return (
                    <TouchableOpacity
                      key={item.key}
                      style={[
                        styles.dayCell,
                        isTod && [styles.todayCell, { borderColor: c.emerald }],
                        isSel && [styles.selectedCell, { backgroundColor: c.emerald }],
                      ]}
                      onPress={() => handlePickDate(item.iso, item.day)}
                      activeOpacity={0.75}
                    >
                      <Text
                        style={[
                          styles.dayText,
                          { color: c.text },
                          isTod && { color: c.emerald, fontWeight: '700' },
                          isSel && { color: c.onEmerald, fontWeight: '800' },
                        ]}
                      >
                        {item.day}
                      </Text>
                      {isTod && !isSel && (
                        <View style={[styles.todayDot, { backgroundColor: c.emerald }]} />
                      )}
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* Footer hint */}
              <Text style={[styles.footerHint, { color: c.textDim }]}>
                {isHi
                  ? '• किसी भी तारीख का लाइव स्टेटस और टाइमटेबल देखें'
                  : '• Check live running status & timetable for any date'}
              </Text>
            </View>
          </TouchableWithoutFeedback>
        </View>
      </TouchableWithoutFeedback>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 360,
    borderRadius: 22,
    borderWidth: 1.5,
    padding: 18,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.5,
    shadowRadius: 20,
    elevation: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  titleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  closeBtn: {
    padding: 4,
  },
  quickRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 16,
  },
  quickChip: {
    flex: 1,
    paddingVertical: 7,
    paddingHorizontal: 4,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickChipToday: {
    borderWidth: 1.5,
  },
  quickChipText: {
    fontSize: 12,
    fontWeight: '600',
  },
  monthNavRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
    paddingHorizontal: 4,
    marginBottom: 8,
  },
  navArrow: {
    padding: 6,
  },
  monthYearText: {
    fontSize: 16,
    fontWeight: '700',
  },
  weekHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    paddingBottom: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(148, 163, 184, 0.2)',
    marginBottom: 8,
  },
  weekDayText: {
    fontSize: 12,
    fontWeight: '600',
    width: 38,
    textAlign: 'center',
  },
  daysGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-around',
  },
  emptyDayCell: {
    width: 38,
    height: 38,
    marginVertical: 3,
  },
  dayCell: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 3,
  },
  todayCell: {
    borderWidth: 1.5,
  },
  selectedCell: {
    shadowColor: '#10B981',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.4,
    shadowRadius: 4,
    elevation: 3,
  },
  dayText: {
    fontSize: 13,
    fontWeight: '600',
  },
  todayDot: {
    position: 'absolute',
    bottom: 3,
    width: 4,
    height: 4,
    borderRadius: 2,
  },
  footerHint: {
    textAlign: 'center',
    fontSize: 11,
    marginTop: 14,
  },
});
