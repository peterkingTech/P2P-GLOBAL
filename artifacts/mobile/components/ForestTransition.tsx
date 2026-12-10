import React, { useEffect, useRef } from "react";
import { Animated, Modal, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import colors from "@/constants/colors";
import { themedStyles } from "@/lib/themedStyles";
import LivingTreeView from "@/components/growth/LivingTreeView";

const PARTICLE_COUNT = 14;

interface ForestTransitionProps {
  onDone: () => void;
}

export function ForestTransition({ onDone }: ForestTransitionProps) {
  const { width: SW, height: SH } = useWindowDimensions();
  const particles = useRef(
    [...Array(PARTICLE_COUNT)].map(() => ({
      progress: new Animated.Value(0),
      angle: Math.random() * Math.PI * 2,
      distance: 90 + Math.random() * 160,
      delay: Math.random() * 400,
    }))
  ).current;
  const textOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const animations = particles.map((p) =>
      Animated.timing(p.progress, {
        toValue: 1,
        duration: 1600,
        delay: p.delay,
        useNativeDriver: true,
      })
    );
    Animated.sequence([
      Animated.timing(textOpacity, { toValue: 1, duration: 500, useNativeDriver: true }),
      Animated.parallel(animations),
      Animated.delay(300),
    ]).start(() => onDone());
  }, []);

  return (
    <Modal visible animationType="fade" statusBarTranslucent>
      <View style={styles.screen}>
        <View style={[styles.center, { width: SW, height: SH * 0.5 }]}>
          {particles.map((p, i) => {
            const translateX = p.progress.interpolate({
              inputRange: [0, 1],
              outputRange: [0, Math.cos(p.angle) * p.distance],
            });
            const translateY = p.progress.interpolate({
              inputRange: [0, 1],
              outputRange: [0, Math.sin(p.angle) * p.distance],
            });
            const opacity = p.progress.interpolate({
              inputRange: [0, 0.15, 0.8, 1],
              outputRange: [0, 1, 1, 0],
            });
            return (
              <Animated.View
                key={i}
                style={[
                  styles.particle,
                  {
                    opacity,
                    transform: [{ translateX }, { translateY }],
                  },
                ]}
              />
            );
          })}
          {/* The real Forest Builder model (the stage this transition celebrates), not a drawn tree. */}
          <View style={styles.tree}>
            <LivingTreeView stageIndex={4} mode="stage" compact background="#0b1f15" />
          </View>
        </View>
        <Animated.Text style={[styles.caption, { bottom: SH * 0.18, opacity: textOpacity }]}>
          Your growth is reaching others now…
        </Animated.Text>
      </View>
    </Modal>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.navBg,
    alignItems: "center",
    justifyContent: "center",
  },
  center: {
    alignItems: "center",
    justifyContent: "center",
  },
  tree: { width: 240, height: 240, borderRadius: 24, overflow: "hidden" },
  particle: {
    position: "absolute",
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.brightYellow,
    shadowColor: colors.brightYellow,
    shadowOpacity: 0.9,
    shadowRadius: 6,
  },
  caption: {
    position: "absolute",
    color: "#E8F5EE",
    fontSize: 16,
    fontFamily: "Inter_500Medium",
    textAlign: "center",
    paddingHorizontal: 32,
  },
}));
