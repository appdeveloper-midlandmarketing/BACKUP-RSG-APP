import React, { useEffect, useRef, useCallback, useState } from 'react';
import {
  View,
  Text,
  Image,
  StyleSheet,
  Animated,
  Easing,
  StatusBar,
} from 'react-native';
import * as ExpoSplashScreen from 'expo-splash-screen';

interface SplashScreenProps {
  isReady: boolean;
  onFinish: () => void;
}

export const SplashScreen: React.FC<SplashScreenProps> = ({
  isReady,
  onFinish,
}) => {
  const logoOpacity = useRef(new Animated.Value(0)).current;
  const logoTranslateY = useRef(new Animated.Value(12)).current;
  const textOpacity = useRef(new Animated.Value(0)).current;
  const textTranslateY = useRef(new Animated.Value(9)).current;

  const [hasStartedAnimation, setHasStartedAnimation] = useState(false);
  const [animationDurationElapsed, setAnimationDurationElapsed] = useState(false);
  const isFinishedRef = useRef(false);

  const startAnimation = useCallback(() => {
    if (hasStartedAnimation) return;
    setHasStartedAnimation(true);

    // Parallel timeline orchestrator for logo and company name
    Animated.parallel([
      // 0.00–0.65s: Fade logo 0% -> 100% and move upward 12dp -> 0dp with gentle ease-out
      Animated.parallel([
        Animated.timing(logoOpacity, {
          toValue: 1,
          duration: 650,
          easing: Easing.out(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(logoTranslateY, {
          toValue: 0,
          duration: 650,
          easing: Easing.out(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
      // 0.40–1.05s: Fade company name 0% -> 100% and move upward 9dp -> 0dp with gentle ease-out
      Animated.sequence([
        Animated.delay(400),
        Animated.parallel([
          Animated.timing(textOpacity, {
            toValue: 1,
            duration: 650,
            easing: Easing.out(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(textTranslateY, {
            toValue: 0,
            duration: 650,
            easing: Easing.out(Easing.ease),
            useNativeDriver: true,
          }),
        ]),
      ]),
    ]).start();

    // 1.05–2.20s: Hold the completed logo and name still.
    // At 2.20s (2200ms total), the timeline duration elapses.
    const timer = setTimeout(() => {
      setAnimationDurationElapsed(true);
    }, 2200);

    return () => clearTimeout(timer);
  }, [hasStartedAnimation, logoOpacity, logoTranslateY, textOpacity, textTranslateY]);

  // Coordinate native splash: hide native splash when animated view is laid out and visible
  const onLayoutRootView = useCallback(async () => {
    try {
      await ExpoSplashScreen.hideAsync();
    } catch {
      // Ignored if native splash was already dismissed
    }
    startAnimation();
  }, [startAnimation]);

  // Fallback to guarantee animation start if onLayout is delayed
  useEffect(() => {
    const timer = setTimeout(() => {
      if (!hasStartedAnimation) {
        ExpoSplashScreen.hideAsync().catch(() => {});
        startAnimation();
      }
    }, 100);
    return () => clearTimeout(timer);
  }, [hasStartedAnimation, startAnimation]);

  // At 2.20s hand off to startup flow; if initialization is still running, hold final frame
  useEffect(() => {
    if (animationDurationElapsed && isReady && !isFinishedRef.current) {
      isFinishedRef.current = true;
      onFinish();
    }
  }, [animationDurationElapsed, isReady, onFinish]);

  return (
    <View style={styles.container} onLayout={onLayoutRootView}>
      <StatusBar barStyle="dark-content" {...({ backgroundColor: '#FFFFFF' } as any)} />
      <View style={styles.centerGroup}>
        <Animated.View
          style={[
            styles.logoContainer,
            {
              opacity: logoOpacity,
              transform: [{ translateY: logoTranslateY }],
            },
          ]}
        >
          <Image
            source={require('../../assets/rsg-logo.png')}
            style={styles.logo}
            resizeMode="contain"
          />
        </Animated.View>

        <Animated.View
          style={[
            styles.textContainer,
            {
              opacity: textOpacity,
              transform: [{ translateY: textTranslateY }],
            },
          ]}
        >
          <Text style={styles.companyName}>
            REGIONAL SECURITY{'\n'}GUARDING
          </Text>
        </Animated.View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
  },
  centerGroup: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  logoContainer: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  logo: {
    width: 96,
    height: 91,
  },
  textContainer: {
    marginTop: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  companyName: {
    color: '#000000',
    fontSize: 18,
    fontWeight: '700',
    letterSpacing: 1.5,
    textAlign: 'center',
    lineHeight: 26,
    textTransform: 'uppercase',
  },
});
