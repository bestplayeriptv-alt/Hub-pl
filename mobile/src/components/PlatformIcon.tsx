import React, { useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { COLORS } from '../theme/colors';

interface PlatformIconProps {
  name: string;
  iconUrl: string | null;
  accentColor?: string;
  size?: number;
}

export function PlatformIcon({
  name,
  iconUrl,
  accentColor = COLORS.surfaceAlt,
  size = 44,
}: PlatformIconProps) {
  const [failed, setFailed] = useState(false);
  const initial = (name.trim().charAt(0) || 'P').toUpperCase();
  const radius = Math.round(size * 0.26);

  return (
    <View
      style={[
        styles.container,
        {
          width: size,
          height: size,
          borderRadius: radius,
          backgroundColor: accentColor || COLORS.surfaceAlt,
        },
      ]}
    >
      {iconUrl && !failed ? (
        <Image
          source={{ uri: iconUrl }}
          style={{ width: size * 0.56, height: size * 0.56 }}
          resizeMode="contain"
          onError={() => setFailed(true)}
        />
      ) : (
        <Text style={[styles.initial, { fontSize: Math.round(size * 0.4) }]}>{initial}</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  initial: {
    color: COLORS.text,
    fontWeight: '700',
  },
});
