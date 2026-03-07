import { Animated, Easing } from 'react-native';

// Fade In Animation
export const fadeIn = (value, duration = 300, delay = 0) => {
  value.setValue(0);
  return Animated.timing(value, {
    toValue: 1,
    duration,
    delay,
    easing: Easing.out(Easing.cubic),
    useNativeDriver: true,
  });
};

// Fade Out Animation
export const fadeOut = (value, duration = 300, delay = 0) => {
  value.setValue(1);
  return Animated.timing(value, {
    toValue: 0,
    duration,
    delay,
    easing: Easing.in(Easing.cubic),
    useNativeDriver: true,
  });
};

// Slide In Animation
export const slideIn = (value, direction = 'up', duration = 300, delay = 0) => {
  const startValue = direction === 'up' ? 100 : direction === 'down' ? -100 : 0;
  const startValueX = direction === 'left' ? 100 : direction === 'right' ? -100 : 0;
  
  value.setValue(direction === 'left' || direction === 'right' ? startValueX : startValue);
  
  return Animated.timing(value, {
    toValue: 0,
    duration,
    delay,
    easing: Easing.out(Easing.cubic),
    useNativeDriver: true,
  });
};

// Slide Out Animation
export const slideOut = (value, direction = 'down', duration = 300, delay = 0) => {
  const endValue = direction === 'up' ? -100 : direction === 'down' ? 100 : 0;
  const endValueX = direction === 'left' ? -100 : direction === 'right' ? 100 : 0;
  
  value.setValue(0);
  
  return Animated.timing(value, {
    toValue: direction === 'left' || direction === 'right' ? endValueX : endValue,
    duration,
    delay,
    easing: Easing.in(Easing.cubic),
    useNativeDriver: true,
  });
};

// Scale Animation
export const scale = (value, toValue = 1, duration = 300, delay = 0) => {
  value.setValue(0);
  return Animated.timing(value, {
    toValue,
    duration,
    delay,
    easing: Easing.elastic(1),
    useNativeDriver: true,
  });
};

// Bounce Animation
export const bounce = (value, duration = 300, delay = 0) => {
  value.setValue(0);
  return Animated.sequence([
    Animated.timing(value, {
      toValue: 1.2,
      duration: duration * 0.6,
      delay,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }),
    Animated.timing(value, {
      toValue: 1,
      duration: duration * 0.4,
      easing: Easing.in(Easing.cubic),
      useNativeDriver: true,
    }),
  ]);
};

// Pulse Animation
export const pulse = (value, duration = 1000) => {
  value.setValue(1);
  return Animated.loop(
    Animated.sequence([
      Animated.timing(value, {
        toValue: 1.1,
        duration: duration / 2,
        easing: Easing.inOut(Easing.ease),
        useNativeDriver: true,
      }),
      Animated.timing(value, {
        toValue: 1,
        duration: duration / 2,
        easing: Easing.inOut(Easing.ease),
        useNativeDriver: true,
      }),
    ])
  );
};

// Shake Animation
export const shake = (value, duration = 500) => {
  value.setValue(0);
  return Animated.sequence([
    Animated.timing(value, { toValue: 10, duration: 100, useNativeDriver: true }),
    Animated.timing(value, { toValue: -10, duration: 100, useNativeDriver: true }),
    Animated.timing(value, { toValue: 10, duration: 100, useNativeDriver: true }),
    Animated.timing(value, { toValue: -10, duration: 100, useNativeDriver: true }),
    Animated.timing(value, { toValue: 0, duration: 100, useNativeDriver: true }),
  ]);
};

// Rotate Animation
export const rotate = (value, toValue = 360, duration = 1000, delay = 0) => {
  value.setValue(0);
  return Animated.timing(value, {
    toValue,
    duration,
    delay,
    easing: Easing.linear,
    useNativeDriver: true,
  });
};

// Spring Animation
export const spring = (value, toValue = 1, tension = 100, friction = 8) => {
  value.setValue(0);
  return Animated.spring(value, {
    toValue,
    tension,
    friction,
    useNativeDriver: true,
  });
};

// Stagger Animation for multiple elements
export const stagger = (animations, staggerDelay = 100) => {
  return Animated.stagger(staggerDelay, animations);
};

// Parallel Animation for multiple elements
export const parallel = (animations) => {
  return Animated.parallel(animations);
};

// Sequence Animation for multiple elements
export const sequence = (animations) => {
  return Animated.sequence(animations);
};

// Progress Ring Animation
export const animateProgress = (value, toValue, duration = 1000, delay = 0) => {
  value.setValue(0);
  return Animated.timing(value, {
    toValue,
    duration,
    delay,
    easing: Easing.out(Easing.cubic),
    useNativeDriver: false, // For progress rings, we need to use native driver false
  });
};

// Card Flip Animation
export const flipCard = (value, duration = 600) => {
  value.setValue(0);
  return Animated.timing(value, {
    toValue: 1,
    duration,
    easing: Easing.inOut(Easing.cubic),
    useNativeDriver: true,
  });
};

// Parallax Animation
export const parallax = (value, scrollY, speed = 0.5) => {
  return Animated.event(
    [{ nativeEvent: { contentOffset: { y: scrollY } } }],
    {
      useNativeDriver: true,
      listener: (event) => {
        const offsetY = event.nativeEvent.contentOffset.y;
        value.setValue(offsetY * speed);
      },
    }
  );
};

// Loading Spinner Animation
export const loadingSpinner = (value) => {
  value.setValue(0);
  return Animated.loop(
    Animated.timing(value, {
      toValue: 1,
      duration: 1000,
      easing: Easing.linear,
      useNativeDriver: true,
    })
  );
};

// Heartbeat Animation
export const heartbeat = (value, duration = 1000) => {
  value.setValue(1);
  return Animated.loop(
    Animated.sequence([
      Animated.timing(value, {
        toValue: 1.3,
        duration: duration * 0.3,
        easing: Easing.inOut(Easing.ease),
        useNativeDriver: true,
      }),
      Animated.timing(value, {
        toValue: 1,
        duration: duration * 0.3,
        easing: Easing.inOut(Easing.ease),
        useNativeDriver: true,
      }),
      Animated.timing(value, {
        toValue: 1.1,
        duration: duration * 0.2,
        easing: Easing.inOut(Easing.ease),
        useNativeDriver: true,
      }),
      Animated.timing(value, {
        toValue: 1,
        duration: duration * 0.2,
        easing: Easing.inOut(Easing.ease),
        useNativeDriver: true,
      }),
    ])
  );
};

// Success Checkmark Animation
export const successCheckmark = (value, duration = 600) => {
  value.setValue(0);
  return Animated.sequence([
    Animated.timing(value, {
      toValue: 1.2,
      duration: duration * 0.4,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }),
    Animated.timing(value, {
      toValue: 1,
      duration: duration * 0.6,
      easing: Easing.elastic(1),
      useNativeDriver: true,
    }),
  ]);
};

// Error X Animation
export const errorX = (value, duration = 600) => {
  value.setValue(0);
  return Animated.sequence([
    Animated.timing(value, {
      toValue: 1.1,
      duration: duration * 0.3,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }),
    Animated.timing(value, {
      toValue: 0.9,
      duration: duration * 0.2,
      easing: Easing.in(Easing.cubic),
      useNativeDriver: true,
    }),
    Animated.timing(value, {
      toValue: 1,
      duration: duration * 0.5,
      easing: Easing.elastic(1),
      useNativeDriver: true,
    }),
  ]);
};

export default {
  fadeIn,
  fadeOut,
  slideIn,
  slideOut,
  scale,
  bounce,
  pulse,
  shake,
  rotate,
  spring,
  stagger,
  parallel,
  sequence,
  animateProgress,
  flipCard,
  parallax,
  loadingSpinner,
  heartbeat,
  successCheckmark,
  errorX,
}; 