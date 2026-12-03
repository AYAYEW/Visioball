// =============================================================================
//  The shared look of the app: cream background, thick black outlines,
//  hard offset shadows and bright colour tiles. Every screen builds on these.
// =============================================================================
import { Ionicons } from '@expo/vector-icons';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { ReactNode, useEffect, useRef } from 'react';
import {
  AccessibilityState,
  Animated,
  Easing,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useI18n } from '../context/I18nContext';
import { useTheme } from '../context/ThemeContext';

/** Tile colours. Text on them is always INK, so contrast stays high in dark mode too. */
export const C = {
  ink: '#111111',
  white: '#FFFFFF',
  yellow: '#FFD23F',
  green: '#7AE582',
  blue: '#6FC3FF',
  pink: '#FF8FAB',
  orange: '#FFB347',
  purple: '#C3A6FF',
  red: '#FF6B6B',
};

/** Fredoka, loaded in app/_layout.tsx. Use these instead of fontWeight. */
export const font = {
  medium: { fontFamily: 'Fredoka_500Medium' },
  semi: { fontFamily: 'Fredoka_600SemiBold' },
  bold: { fontFamily: 'Fredoka_700Bold' },
} as const;

export const OUTLINE = 3;

export function hardShadow(ink: string, size = 5): ViewStyle {
  return { boxShadow: `${size - 1}px ${size}px 0px ${ink}` };
}

// ---------------------------------------------------------------------------
//  Box: an outlined block with a hard shadow. Press: the same, but it sinks
//  into its shadow while pressed, like a real button.
// ---------------------------------------------------------------------------
type BoxProps = {
  children?: ReactNode;
  color?: string;
  radius?: number;
  shadow?: number;
  style?: StyleProp<ViewStyle>;
};

export function Box({ children, color, radius = 24, shadow = 5, style }: BoxProps) {
  const { theme } = useTheme();
  return (
    <View
      style={[
        { backgroundColor: color ?? theme.card, borderColor: theme.ink, borderRadius: radius, borderWidth: OUTLINE },
        shadow > 0 && hardShadow(theme.ink, shadow),
        style,
      ]}
    >
      {children}
    </View>
  );
}

type PressProps = BoxProps & {
  accessibilityHint?: string;
  accessibilityLabel?: string;
  accessibilityRole?: 'button' | 'switch' | 'tab';
  accessibilityState?: AccessibilityState;
  disabled?: boolean;
  onPress?: () => void;
};

export function Press({
  accessibilityHint,
  accessibilityLabel,
  accessibilityRole = 'button',
  accessibilityState,
  children,
  color,
  disabled = false,
  onPress,
  radius = 24,
  shadow = 5,
  style,
}: PressProps) {
  const { theme } = useTheme();
  return (
    <Pressable
      accessibilityHint={accessibilityHint}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole={accessibilityRole}
      accessibilityState={{ disabled, ...accessibilityState }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        { backgroundColor: color ?? theme.card, borderColor: theme.ink, borderRadius: radius, borderWidth: OUTLINE },
        hardShadow(theme.ink, shadow),
        pressed && { boxShadow: 'none', transform: [{ translateX: shadow - 1 }, { translateY: shadow }] },
        disabled && styles.disabled,
        style,
      ]}
    >
      {children}
    </Pressable>
  );
}

// ---------------------------------------------------------------------------
//  Small parts
// ---------------------------------------------------------------------------
type ChipProps = {
  accessibilityLabel?: string;
  color: string;
  icon?: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress?: () => void;
};

/** Status pill, e.g. "Connected" or "79% battery". Pressable when onPress is given. */
export function Chip({ accessibilityLabel, color, icon, label, onPress }: ChipProps) {
  const content = (
    <View style={styles.chipInner}>
      {icon && <Ionicons color={C.ink} name={icon} size={16} />}
      <Text style={styles.chipText}>{label}</Text>
    </View>
  );
  if (!onPress) {
    return (
      <Box color={color} radius={18} shadow={4} style={styles.chip}>
        <View accessible accessibilityLabel={accessibilityLabel ?? label}>{content}</View>
      </Box>
    );
  }
  return (
    <Press accessibilityLabel={accessibilityLabel ?? label} color={color} onPress={onPress} radius={18} shadow={4} style={styles.chip}>
      {content}
    </Press>
  );
}

type RoundIconProps = {
  color?: string;
  icon: keyof typeof Ionicons.glyphMap;
  size?: number;
};

/** White circle with an icon, used inside tiles (the tile itself is the button). */
export function RoundIcon({ color = C.white, icon, size = 48 }: RoundIconProps) {
  const nudge = icon === 'play' ? size * 0.05 : 0; // play triangles look off-centre otherwise
  return (
    <View
      style={[
        styles.round,
        hardShadow(C.ink, 3),
        { backgroundColor: color, borderRadius: size / 2, height: size, width: size },
      ]}
    >
      <Ionicons color={C.ink} name={icon} size={size * 0.45} style={{ marginLeft: nudge }} />
    </View>
  );
}

type RoundButtonProps = RoundIconProps & {
  accessibilityLabel: string;
  disabled?: boolean;
  onPress: () => void;
  shadow?: number;
};

export function RoundButton({ accessibilityLabel, color = C.white, disabled, icon, onPress, shadow = 4, size = 52 }: RoundButtonProps) {
  const nudge = icon === 'play' ? size * 0.05 : 0;
  return (
    <Press
      accessibilityLabel={accessibilityLabel}
      color={color}
      disabled={disabled}
      onPress={onPress}
      radius={size / 2}
      shadow={shadow}
      style={[styles.round, { height: size, width: size }]}
    >
      <Ionicons color={C.ink} name={icon} size={size * 0.45} style={{ marginLeft: nudge }} />
    </Press>
  );
}

type ScreenTitleProps = { onBack?: () => void; subtitle?: string; title: string };

export function ScreenTitle({ onBack, subtitle, title }: ScreenTitleProps) {
  const { theme } = useTheme();
  const { t } = useI18n();
  return (
    <View style={styles.titleWrap}>
      <View style={styles.titleRow}>
        {onBack && <RoundButton accessibilityLabel={t('goBack')} icon="arrow-back" onPress={onBack} size={46} />}
        <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>{title}</Text>
      </View>
      {subtitle ? <Text style={[styles.subtitle, { color: theme.textMuted }]}>{subtitle}</Text> : null}
    </View>
  );
}

type ToggleProps = { accessibilityLabel: string; onValueChange: (value: boolean) => void; value: boolean };

export function Toggle({ accessibilityLabel, onValueChange, value }: ToggleProps) {
  const { theme } = useTheme();
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="switch"
      accessibilityState={{ checked: value }}
      hitSlop={8}
      onPress={() => onValueChange(!value)}
      style={[styles.toggleTrack, { backgroundColor: value ? C.green : theme.tickInactive, borderColor: theme.ink }]}
    >
      <View style={[styles.toggleKnob, { borderColor: theme.ink }, value && styles.toggleKnobOn]} />
    </Pressable>
  );
}

// ---------------------------------------------------------------------------
//  The ball drawing (yellow ball with seams, sound waves when playing).
// ---------------------------------------------------------------------------
type BallProps = { playing?: boolean; size?: number; waves?: boolean };

function Wave({ height, index, opacity, ink }: { height: number; index: number; ink: string; opacity: Animated.AnimatedInterpolation<number> | number }) {
  const radius = height * 0.62;
  const visible = height * 0.18;
  return (
    <Animated.View style={{ height, marginLeft: index === 0 ? 10 : 6, opacity, overflow: 'hidden', width: visible + OUTLINE }}>
      <View
        style={{
          borderColor: ink,
          borderRadius: radius,
          borderWidth: OUTLINE + 0.5,
          height: radius * 2,
          position: 'absolute',
          right: 0,
          top: height / 2 - radius,
          width: radius * 2,
        }}
      />
    </Animated.View>
  );
}

export function Ball({ playing = false, size = 150, waves = true }: BallProps) {
  const { theme } = useTheme();
  const pulse = useRef(new Animated.Value(0)).current;
  const s = size;

  useEffect(() => {
    if (!playing) {
      pulse.stopAnimation();
      pulse.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { duration: 700, easing: Easing.inOut(Easing.quad), toValue: 1, useNativeDriver: true }),
        Animated.timing(pulse, { duration: 700, easing: Easing.inOut(Easing.quad), toValue: 0, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [playing, pulse]);

  const innerWave = playing ? pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 0.35] }) : 1;
  const outerWave = playing ? pulse.interpolate({ inputRange: [0, 1], outputRange: [0.35, 1] }) : 1;
  const bob = pulse.interpolate({ inputRange: [0, 1], outputRange: [0, -4] });

  // Each seam is the edge of a big circle (diameter 1.8 x ball), clipped by the ball.
  const seam = (centerX: number, centerY: number) => (
    <View
      style={{
        borderColor: C.ink,
        borderRadius: s * 0.9,
        borderWidth: OUTLINE,
        height: s * 1.8,
        left: (centerX - 0.9) * s,
        position: 'absolute',
        top: (centerY - 0.9) * s,
        width: s * 1.8,
      }}
    />
  );

  return (
    <View accessible={false} importantForAccessibility="no-hide-descendants" style={styles.ballRow}>
      <Animated.View
        style={[
          { backgroundColor: C.yellow, borderColor: theme.ink, borderRadius: s / 2, borderWidth: OUTLINE, height: s, width: s },
          hardShadow(theme.ink, 6),
          { transform: [{ translateY: bob }] },
        ]}
      >
        <View style={{ borderRadius: s / 2, flex: 1, overflow: 'hidden' }}>
          {seam(-0.45, 0.5)}
          {seam(1.5, 0.5)}
          {seam(0.5, -0.38)}
        </View>
      </Animated.View>
      {waves && (
        <View style={[styles.waves, { width: s * 0.38 }]}>
          <Wave height={s * 0.42} index={0} ink={theme.ink} opacity={innerWave} />
          <Wave height={s * 0.66} index={1} ink={theme.ink} opacity={outerWave} />
        </View>
      )}
    </View>
  );
}

// ---------------------------------------------------------------------------
//  Bottom tab bar (used by app/(tabs)/_layout.tsx)
// ---------------------------------------------------------------------------
const TAB_ICONS: Record<string, { icon: keyof typeof Ionicons.glyphMap; label: string }> = {
  control: { icon: 'home-outline', label: 'tabHome' },
  sound: { icon: 'musical-notes-outline', label: 'tabSounds' },
  soundboard: { icon: 'grid-outline', label: 'tabBoard' },
  settings: { icon: 'settings-outline', label: 'tabSettings' },
};

export function TabBar({ navigation, state }: BottomTabBarProps) {
  const { theme } = useTheme();
  const { t } = useI18n();
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.tabOuter, { backgroundColor: theme.bg, paddingBottom: Math.max(insets.bottom, 12) }]}>
      <Box radius={28} style={styles.tabBar}>
        {state.routes.map((route, index) => {
          const focused = state.index === index;
          const item = TAB_ICONS[route.name] ?? { icon: 'ellipse-outline', label: route.name };
          const label = t(item.label);

          const onPress = () => {
            const event = navigation.emit({ canPreventDefault: true, target: route.key, type: 'tabPress' });
            if (!focused && !event.defaultPrevented) navigation.navigate(route.name, route.params);
          };

          return (
            <Pressable
              key={route.key}
              accessibilityLabel={label}
              accessibilityRole="tab"
              accessibilityState={{ selected: focused }}
              onPress={onPress}
              style={[
                styles.tabItem,
                focused && [styles.tabItemActive, { borderColor: theme.ink }, hardShadow(theme.ink, 3)],
              ]}
            >
              <Ionicons color={focused ? C.ink : theme.text} name={item.icon} size={22} />
              <Text numberOfLines={1} style={[styles.tabLabel, { color: focused ? C.ink : theme.text }]}>{label}</Text>
            </Pressable>
          );
        })}
      </Box>
    </View>
  );
}

const styles = StyleSheet.create({
  disabled: { opacity: 0.5 },
  chip: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 14, paddingVertical: 6 },
  chipInner: { alignItems: 'center', flexDirection: 'row', gap: 6 },
  chipText: { ...font.semi, color: C.ink, fontSize: 15 },
  round: { alignItems: 'center', borderColor: C.ink, borderWidth: OUTLINE, justifyContent: 'center' },
  titleWrap: { gap: 6, marginBottom: 18, marginTop: 12 },
  titleRow: { alignItems: 'center', flexDirection: 'row', gap: 14 },
  title: { ...font.bold, flexShrink: 1, fontSize: 32, lineHeight: 38 },
  subtitle: { ...font.medium, fontSize: 17, lineHeight: 23 },
  toggleTrack: { borderRadius: 18, borderWidth: OUTLINE, height: 34, justifyContent: 'center', paddingHorizontal: 3, width: 60 },
  toggleKnob: { backgroundColor: C.white, borderRadius: 12, borderWidth: OUTLINE, height: 24, width: 24 },
  toggleKnobOn: { transform: [{ translateX: 26 }] },
  ballRow: { alignItems: 'center', flexDirection: 'row', justifyContent: 'center' },
  waves: { alignItems: 'center', flexDirection: 'row' },
  tabOuter: { paddingHorizontal: 16, paddingTop: 8 },
  tabBar: { flexDirection: 'row', gap: 4, padding: 6 },
  tabItem: { alignItems: 'center', borderColor: 'transparent', borderRadius: 20, borderWidth: OUTLINE, flex: 1, gap: 2, minHeight: 60, justifyContent: 'center' },
  tabItemActive: { backgroundColor: C.yellow },
  tabLabel: { ...font.semi, fontSize: 13 },
});
