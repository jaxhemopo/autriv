import React from 'react';
import { Image } from 'expo-image';
import { StyleSheet, View, ActivityIndicator } from 'react-native';

const blurhash = 'L6PZfSi_.AyE_3t7t7R**0o#DgR4';

/**
 * A wrapper around expo-image for consistent caching and transitions.
 * @param {Object} props - Standard Image props + source
 */
export default function CachedImage({ source, style, contentFit = 'contain', ...props }) {
    return (
        <Image
            style={style}
            source={source}
            placeholder={blurhash}
            contentFit={contentFit}
            transition={200} // Smooth 200ms fade-in
            cachePolicy="disk" // Explicitly cache to disk
            {...props}
        />
    );
}
