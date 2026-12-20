import { useEventListener } from 'expo';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useCallback, useEffect, useState } from 'react';
import { AccessibilityInfo, AppState, Image, Linking, Modal, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

const enabled = process.env.EXPO_PUBLIC_UAT_FIRE_ICE_BRAND === '1';
const launchClip = require('../assets/uat-brand/launch.mp4');
const staticMark = require('../assets/uat-brand/icon.png');
let checkedThisLaunch = false;

export function UatBrandIntro() {
  const [visible, setVisible] = useState(false);
  const dismiss = useCallback(() => setVisible(false), []);

  useEffect(() => {
    if (!enabled || Platform.OS === 'web' || checkedThisLaunch) return;
    // This is decorative: do not delay routing or show it late over another screen.
    let active = true;
    const timer = setTimeout(() => { active = false; }, 350);
    const reduceMotionChange = AccessibilityInfo.addEventListener('reduceMotionChanged', (value) => {
      if (value) {
        active = false;
        dismiss();
      }
    });
    const screenReaderChange = AccessibilityInfo.addEventListener('screenReaderChanged', (value) => {
      if (value) {
        active = false;
        dismiss();
      }
    });
    const stateChange = AppState.addEventListener('change', (state) => {
      if (state !== 'active') {
        active = false;
        dismiss();
      }
    });
    void Promise.all([
      AccessibilityInfo.isReduceMotionEnabled(),
      AccessibilityInfo.isScreenReaderEnabled(),
      Linking.getInitialURL(),
    ]).then(([reduceMotion, screenReader, initialUrl]) => {
      if (!active || checkedThisLaunch) return;
      checkedThisLaunch = true;
      if (!reduceMotion && !screenReader && !initialUrl && AppState.currentState !== 'background') {
        setVisible(true);
      }
    }).catch(() => { /* Missing accessibility or link data: retain the normal startup. */ });
    return () => {
      active = false;
      clearTimeout(timer);
      reduceMotionChange.remove();
      screenReaderChange.remove();
      stateChange.remove();
    };
  }, [dismiss]);

  return visible ? <BrandMoment onDismiss={dismiss} /> : null;
}

function BrandMoment({ onDismiss }: { onDismiss: () => void }) {
  const [firstFrame, setFirstFrame] = useState(false);
  const { width, height } = useWindowDimensions();
  const side = Math.min(width, height * 0.72, 520);
  const player = useVideoPlayer(launchClip, (instance) => {
    instance.muted = true;
    instance.loop = false;
    instance.play();
  });
  useEventListener(player, 'playToEnd', onDismiss);
  useEventListener(player, 'statusChange', ({ status }) => {
    if (status === 'error') onDismiss();
  });
  useEffect(() => {
    const timer = setTimeout(onDismiss, 3600);
    return () => clearTimeout(timer);
  }, [onDismiss]);

  return (
    <Modal animationType="none" presentationStyle="fullScreen" onRequestClose={onDismiss}>
      <SafeAreaView style={styles.screen}>
        <View style={styles.stage}>
          <View style={{ width: side, height: side }} pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
            <Image accessibilityIgnoresInvertColors source={staticMark} resizeMode="contain" style={styles.art} />
            <VideoView
              style={[styles.art, { opacity: firstFrame ? 1 : 0 }]}
              player={player}
              contentFit="contain"
              nativeControls={false}
              surfaceType="textureView"
              onFirstFrameRender={() => setFirstFrame(true)}
            />
          </View>
        </View>
        <Pressable accessibilityRole="button" onPress={onDismiss} style={styles.skip}>
          <Text style={styles.skipLabel}>Skip intro</Text>
        </Pressable>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#120D22' },
  stage: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  art: { ...StyleSheet.absoluteFillObject, width: '100%', height: '100%' },
  skip: { alignSelf: 'center', minHeight: 48, minWidth: 90, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 16, marginBottom: 20 },
  skipLabel: { color: '#FFF', fontSize: 15, fontWeight: '600' },
});
