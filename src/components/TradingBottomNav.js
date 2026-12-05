import React from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const TRADING_TABS = [
  {
    id: 'trade',
    label: 'Trade Order',
    icon: 'swap-horizontal-circle-outline',
    iconActive: 'swap-horizontal-circle',
  },
  {
    id: 'holdings',
    label: 'Holdings',
    icon: 'briefcase-outline',
    iconActive: 'briefcase',
  },
  {
    id: 'report',
    label: 'Order Report',
    icon: 'clipboard-list-outline',
    iconActive: 'clipboard-list',
  },
];

/**
 * Clean Bottom Navigation bar for Trading screens without bottom CTA buttons
 * (Holdings, Order Report). Selected tab updates icon color and text color only.
 */
export default function TradingBottomNav({ activeTab, onSelectTab }) {
  const insets = useSafeAreaInsets();
  const bottomPad = Math.max(insets.bottom, Platform.OS === 'android' ? 12 : 8);

  return (
    <View style={[styles.wrapper, { paddingBottom: bottomPad }]}>
      <View style={styles.row} accessibilityRole="tablist">
        {TRADING_TABS.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <Pressable
              key={tab.id}
              style={styles.tabTouch}
              onPress={() => onSelectTab?.(tab.id)}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              accessibilityLabel={tab.label}
            >
              <MaterialCommunityIcons
                name={active ? tab.iconActive : tab.icon}
                size={21}
                color={active ? '#34D399' : '#64748B'}
              />
              <Text
                numberOfLines={1}
                style={[styles.tabLabel, active && styles.tabLabelActive]}
              >
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    flexShrink: 0,
    backgroundColor: '#030712',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(51, 65, 85, 0.5)',
    paddingTop: 8,
    paddingHorizontal: 10,
  },
  row: {
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
  },
  tabTouch: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 4,
  },
  tabLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#94A3B8',
    marginTop: 3,
    textAlign: 'center',
  },
  tabLabelActive: {
    color: '#34D399',
  },
});
