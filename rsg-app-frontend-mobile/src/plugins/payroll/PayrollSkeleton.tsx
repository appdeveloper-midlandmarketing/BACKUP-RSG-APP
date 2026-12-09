import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { theme } from '../../theme';

export const PayrollSkeletonBox: React.FC<{
  width?: number | `${number}%`;
  height?: number;
  borderRadius?: number;
}> = ({ width = '100%', height = 16, borderRadius = 8 }) => {
  const opacity = useRef(new Animated.Value(0.45)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, {
          toValue: 0.9,
          duration: 650,
          useNativeDriver: true,
        }),
        Animated.timing(opacity, {
          toValue: 0.45,
          duration: 650,
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [opacity]);

  return (
    <Animated.View
      style={[
        styles.box,
        {
          width,
          height,
          borderRadius,
          opacity,
        },
      ]}
    />
  );
};

export const PayrollListSkeleton: React.FC<{ rows?: number }> = ({ rows = 5 }) => {
  return (
    <View style={styles.container}>
      <PayrollSkeletonBox width="100%" height={92} borderRadius={14} />
      {Array.from({ length: rows }).map((_, i) => (
        <View key={i} style={styles.rowCard}>
          <View style={styles.rowLeft}>
            <PayrollSkeletonBox width="45%" height={15} />
            <PayrollSkeletonBox width="68%" height={12} />
          </View>
          <PayrollSkeletonBox width={72} height={24} borderRadius={12} />
        </View>
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  box: {
    backgroundColor: theme.colors.backgroundDarker,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  container: {
    gap: 12,
  },
  rowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 14,
    padding: 14,
    gap: 12,
  },
  rowLeft: {
    flex: 1,
    gap: 8,
  },
});
