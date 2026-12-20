import { useEventListener } from 'expo';
import { useFocusEffect } from 'expo-router';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useCallback, useEffect, useState } from 'react';
import { AccessibilityInfo, AppState, Image, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { brandMotion, type BrandMotionPhase } from '@xtra/shared';
import { colors } from './theme';

export const brandMotionEnabled = process.env.EXPO_PUBLIC_UAT_FIRE_ICE_BRAND === '1' && Platform.OS !== 'web';

const clips = {
  burning: require('../assets/uat-brand/motion/burning.mp4'),
  cooling: require('../assets/uat-brand/motion/cooling.mp4'),
  frozen: require('../assets/uat-brand/motion/frozen.mp4'),
} as const;
const fallback = require('../assets/uat-brand/motion/fire-static.png');

export function BrandMotion({ phase, label, size = 68 }: { phase: BrandMotionPhase; label: string; size?: number }) {
  const [focus, setFocus] = useState(false);
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const [reduce, setReduce] = useState(true);
  const [paused, setPaused] = useState(false);
  useFocusEffect(useCallback(() => {
    setFocus(true);
    return () => setFocus(false);
  }, []));
  useEffect(() => {
    if (!brandMotionEnabled) return;
    let mounted = true;
    let preferenceChanged = false;
    const preference = AccessibilityInfo.addEventListener('reduceMotionChanged', (value) => {
      preferenceChanged = true;
      setReduce(value);
    });
    void AccessibilityInfo.isReduceMotionEnabled().then((value) => {
      if (mounted && !preferenceChanged) setReduce(value);
    }).catch(() => {});
    const appState = AppState.addEventListener('change', (state) => setForeground(state === 'active'));
    setForeground(AppState.currentState === 'active');
    return () => {
      mounted = false;
      preference.remove();
      appState.remove();
    };
  }, []);
  const canAnimate = brandMotionEnabled && !reduce && focus && foreground;
  return (
    <View style={styles.wrapper}>
      <View style={{ width: size, height: size, borderRadius: size * 0.24, overflow: 'hidden' }} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Image source={fallback} style={styles.art} />
        {canAnimate && !paused && <MotionClip key={phase} phase={phase} />}
      </View>
      <Text accessibilityLiveRegion="polite" style={styles.label}>{label}</Text>
      {canAnimate && (brandMotion[phase].loops || paused) && <Pressable
        accessibilityRole="button"
        onPress={() => setPaused((value) => !value)}
        style={styles.motionButton}>
        <Text style={styles.motionText}>{paused ? 'Resume animation' : 'Pause animation'}</Text>
      </Pressable>}
    </View>
  );
}

function MotionClip({ phase }: { phase: BrandMotionPhase }) {
  const [ready, setReady] = useState(false);
  const player = useVideoPlayer(clips[phase], (instance) => {
    instance.loop = brandMotion[phase].loops;
    instance.muted = true;
    instance.audioMixingMode = 'mixWithOthers';
    instance.play();
  });
  useEventListener(player, 'statusChange', ({ status }) => {
    if (status === 'error') setReady(false);
  });
  return <VideoView style={[styles.art, { opacity: ready ? 1 : 0 }]}
    player={player} nativeControls={false} contentFit="contain" surfaceType="textureView"
    onFirstFrameRender={() => setReady(true)} />;
}

const styles = StyleSheet.create({
  wrapper: { alignItems: 'center', gap: 6 },
  art: { ...StyleSheet.absoluteFillObject, width: '100%', height: '100%' },
  label: { color: colors.ink, fontSize: 14, fontWeight: '600', textAlign: 'center' },
  motionButton: { minHeight: 44, paddingHorizontal: 12, justifyContent: 'center' },
  motionText: { color: colors.ink, fontSize: 13, textDecorationLine: 'underline' },
});
