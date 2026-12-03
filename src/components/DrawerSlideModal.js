import React, { useEffect, useState } from 'react';
import {
  Animated,
  BackHandler,
  Easing,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { BlurView } from 'expo-blur';

/**
 * Full-screen horizontal slide container using the exact same animation physics
 * as SideDrawer (hamburger menu): 300ms cubic ease-out open, 240ms cubic ease-in close,
 * blurred backdrop fade, and left-to-right horizontal slide.
 */
export default function DrawerSlideModal({ visible, onClose, children }) {
  const { width } = useWindowDimensions();
  const [progress] = useState(() => new Animated.Value(visible ? 1 : 0));

  useEffect(() => {
    Animated.timing(progress, {
      toValue: visible ? 1 : 0,
      duration: visible ? 300 : 240,
      easing: visible ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [visible, progress]);

  // Handle Android hardware back button while this screen is visible
  useEffect(() => {
    if (!visible || typeof onClose !== 'function') return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => {
      if (sub && typeof sub.remove === 'function') sub.remove();
    };
  }, [visible, onClose]);

  const translateX = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [-width - 12, 0],
  });

  return (
    <View
      style={[StyleSheet.absoluteFill, styles.layerRoot]}
      pointerEvents={visible ? 'auto' : 'none'}
    >
      {/* Blurred backdrop matching SideDrawer */}
      <Animated.View
        style={[StyleSheet.absoluteFill, { opacity: progress }]}
        pointerEvents={visible ? 'auto' : 'none'}
      >
        {visible && (
          <BlurView
            intensity={30}
            tint="dark"
            experimentalBlurMethod="dimezisBlurView"
            style={StyleSheet.absoluteFill}
          />
        )}
        <Pressable style={[StyleSheet.absoluteFill, styles.backdropTint]} onPress={onClose} />
      </Animated.View>

      {/* Full-screen horizontally sliding panel */}
      <Animated.View
        pointerEvents={visible ? 'auto' : 'none'}
        style={[
          styles.panel,
          {
            width,
            transform: [{ translateX }],
          },
        ]}
      >
        {children}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  layerRoot: {
    zIndex: 50,
    elevation: 30,
  },
  backdropTint: {
    backgroundColor: 'rgba(3, 7, 18, 0.45)',
  },
  panel: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    overflow: 'hidden',
  },
});
