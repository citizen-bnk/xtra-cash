import { Animated, ImageBackground, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRef, useState } from 'react';
import { Logo } from './ui';
import { colors } from './theme';

const CARD = require('../assets/card.jpg');
const CARD_FROZEN = require('../assets/card-frozen.jpg');

/**
 * The XTRA-CASH card: the official card artwork (logo and chip are printed on it) with the
 * cardholder's details on top. A frozen card shows the frosted ice artwork with its own logo.
 * Mirrors XtraCard in @xtra/ui. No card-network logo until XTRA-CASH has an issuing agreement.
 */
export function XtraCard({ name, maskedPan, expiry, frozen, interactive = false, kind = 'VIRTUAL', pan, cvv }: { name: string; maskedPan: string; expiry: string; frozen?: boolean; interactive?: boolean; kind?: 'VIRTUAL' | 'PHYSICAL'; pan?: string; cvv?: string }) {
  const [flipped, setFlipped] = useState(false);
  const rotation = useRef(new Animated.Value(0)).current;
  const frontRotate = rotation.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '180deg'] });
  const backRotate = rotation.interpolate({ inputRange: [0, 1], outputRange: ['180deg', '360deg'] });
  const shownCvv = cvv ? kind === 'PHYSICAL' ? `••${cvv.slice(-1)}` : cvv : '•••';
  const toggle = () => {
    const next = !flipped;
    setFlipped(next);
    Animated.timing(rotation, { toValue: next ? 1 : 0, duration: 420, useNativeDriver: true }).start();
  };
  const ink = frozen ? colors.ink : colors.white;
  const shadow = frozen ? null : s.shadow;
  const front = (
    <ImageBackground
      source={frozen ? CARD_FROZEN : CARD}
      resizeMode="cover"
      style={[s.card, { width: '100%', height: '100%', backgroundColor: frozen ? '#8cc4e3' : colors.brand }]}
      accessibilityRole="image"
      accessibilityLabel={`XTRA-CASH card ${maskedPan}${frozen ? ', frozen' : ''}`}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        {frozen ? <Logo /> : <View />}
        {frozen && <Text style={s.frozen}>FROZEN</Text>}
      </View>
      <View style={{ gap: 6 }}>
        <Text style={[{ color: ink, fontSize: 20, letterSpacing: 2, fontVariant: ['tabular-nums'] }, shadow]}>{maskedPan}</Text>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Text style={[{ color: ink, opacity: 0.9, fontSize: 12, fontWeight: '600' }, shadow]}>{name}</Text>
          <Text style={[{ color: ink, opacity: 0.9, fontSize: 12, fontWeight: '600' }, shadow]}>{expiry}</Text>
        </View>
      </View>
    </ImageBackground>
  );
  if (!interactive) return front;
  return <View style={{ alignItems: 'center' }}>
    <Pressable accessibilityRole="button" accessibilityLabel={flipped ? 'Show front of XTRA-CASH card' : 'Flip XTRA-CASH card to view details'} accessibilityState={{ selected: flipped }} onPress={toggle} style={s.flipContainer}>
      <Animated.View style={[s.flipFace, { transform: [{ perspective: 1000 }, { rotateY: frontRotate }] }]}>{front}</Animated.View>
      <Animated.View style={[s.flipFace, s.cardBack, { transform: [{ perspective: 1000 }, { rotateY: backRotate }] }]}>
        <View style={s.magStripe} />
        <View style={s.signatureRow}><Text style={s.smallWhite}>SECURITY CODE</Text><Text style={s.cvv}>{shownCvv}</Text></View>
        <Text style={[s.smallWhite, { marginTop: 18 }]}>CARD NUMBER</Text>
        <Text style={s.backValue}>{pan ?? maskedPan}</Text>
        <Text style={[s.smallWhite, { marginTop: 14 }]}>EXPIRES</Text>
        <Text style={s.backValue}>{expiry}</Text>
        {(!pan || !cvv) && <Text style={s.unavailable}>Full card details are not available from the current issuer connection.</Text>}
      </Animated.View>
    </Pressable>
    <Text style={s.flipHint}>Tap card to {flipped ? 'show front' : 'view card details'}</Text>
  </View>;
}

const s = StyleSheet.create({
  card: { borderRadius: 20, overflow: 'hidden', padding: 20, aspectRatio: 1.586, justifyContent: 'space-between' },
  flipContainer: { width: '100%', maxWidth: 420, aspectRatio: 1.586, position: 'relative' },
  flipFace: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backfaceVisibility: 'hidden' },
  cardBack: { borderRadius: 20, overflow: 'hidden', padding: 20, backgroundColor: '#45106a', justifyContent: 'flex-start' },
  magStripe: { height: 38, marginHorizontal: -20, marginTop: 10, backgroundColor: 'rgba(0,0,0,.75)' },
  signatureRow: { height: 28, marginTop: 14, paddingHorizontal: 10, backgroundColor: '#fff', borderRadius: 4, flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 10 },
  cvv: { color: colors.ink, fontWeight: '900', letterSpacing: 3 },
  smallWhite: { color: 'rgba(255,255,255,.75)', fontSize: 9, fontWeight: '800', letterSpacing: 1 },
  backValue: { color: colors.white, fontSize: 13, fontWeight: '800', letterSpacing: 1.5, marginTop: 3 },
  unavailable: { color: 'rgba(255,255,255,.72)', fontSize: 8, position: 'absolute', bottom: 6, left: 20, right: 20 },
  flipHint: { color: colors.purple, fontSize: 12, fontWeight: '700', marginTop: 8 },
  shadow: { textShadowColor: 'rgba(0,0,0,0.45)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 3 },
  frozen: { color: colors.white, fontWeight: '700', backgroundColor: 'rgba(27,16,48,0.8)', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, overflow: 'hidden', fontSize: 12 },
});
