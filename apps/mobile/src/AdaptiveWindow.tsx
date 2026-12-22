import { requireOptionalNativeModule } from 'expo';
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, useWindowDimensions, View, type ViewStyle } from 'react-native';
import { contentLayout, tabletopInsets, type FoldRegion } from './window-layout';
import { colors } from './theme';

type FoldModule = {
  addListener(event: 'onFoldChange', callback: (data: { region: FoldRegion | null }) => void): { remove(): void };
};

const nativeFold = requireOptionalNativeModule<FoldModule>('XtraFold');
const FoldContext = createContext<FoldRegion | null>(null);

export function AdaptiveWindow({ children }: { children: ReactNode }) {
  const [fold, setFold] = useState<FoldRegion | null>(null);
  const { height } = useWindowDimensions();
  useEffect(() => {
    const subscription = nativeFold?.addListener('onFoldChange', ({ region }) => setFold(region));
    return () => subscription?.remove();
  }, []);
  const insets = tabletopInsets(height, fold);
  return (
    <FoldContext.Provider value={fold}>
      <View style={{ flex: 1, paddingTop: insets.top, paddingBottom: insets.bottom, backgroundColor: colors.surface }}>
        {children}
      </View>
    </FoldContext.Provider>
  );
}

export function useAdaptiveNavigation() {
  const { width, height, fontScale } = useWindowDimensions();
  const fold = useContext(FoldContext);
  const bookFold = fold?.axis === 'vertical' ? fold : null;
  const rail = height >= 480 && (
    bookFold ? bookFold.start >= 340 && width - bookFold.start - bookFold.size >= 280 :
      width >= 840 && fontScale <= 1.3 && !fold
  );
  const dock = bookFold && !rail ? contentLayout(0, width, fontScale, width, false, bookFold) : null;
  return {
    rail,
    dockStyle: dock ? { width: dock.width, marginLeft: dock.left } : undefined,
    barHeight: 76 + Math.min(24, Math.max(0, (fontScale - 1) * 24)),
  };
}

export function AdaptiveContent({
  children, secondary, maxWidth = 680, style, columnStyle,
}: {
  children: ReactNode;
  secondary?: ReactNode;
  maxWidth?: number;
  style?: ViewStyle;
  columnStyle?: ViewStyle;
}) {
  const fold = useContext(FoldContext);
  const { width, fontScale } = useWindowDimensions();
  const frame = useRef<View>(null);
  const [localWidth, setLocalWidth] = useState<number>();
  const [windowX, setWindowX] = useState(0);
  const hasVerticalFold = fold?.axis === 'vertical';

  useLayoutEffect(() => {
    if (hasVerticalFold) frame.current?.measureInWindow((x) => setWindowX(x));
  }, [hasVerticalFold, localWidth, width]);

  const paired = secondary !== undefined;
  const available = localWidth ?? width;
  const layout = contentLayout(windowX, available, fontScale, maxWidth, paired, fold);
  const widthStyle = localWidth === undefined ? { width: '100%' as const, maxWidth } : {
    width: layout.width, marginLeft: layout.left,
  };

  return (
    <View ref={frame} collapsable={false} onLayout={event => setLocalWidth(event.nativeEvent.layout.width)} style={[s.frame, style]}>
      <View style={[
        widthStyle, paired && { flexDirection: layout.columns ? 'row' : 'column', gap: layout.columns ? layout.gap : 16 },
        style?.flex === 1 ? s.fill : undefined,
      ]}>
        <View style={[columnStyle, layout.columns ? { width: layout.columns[0] } : s.fill]}>
          {children}
        </View>
        {paired && <View style={[columnStyle, layout.columns && { width: layout.columns[1] }]}>{secondary}</View>}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  frame: { width: '100%' },
  fill: { flexGrow: 1, minWidth: 0 },
});
