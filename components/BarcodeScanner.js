import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  Dimensions,
  ActivityIndicator,
} from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../context/ThemeContext';

const { width, height } = Dimensions.get('window');

export default function BarcodeScanner({ onBarcodeScanned, onClose, style, showUI = true, stopScanning = false }) {
  const { colors } = useTheme();
  const [permission, requestPermission] = useCameraPermissions();
  const [scanned, setScanned] = useState(false);
  const [isScanning, setIsScanning] = useState(true);
  const cameraRef = useRef(null);
  const lastScannedRef = useRef('');
  const lastScanTimeRef = useRef(0);

  useEffect(() => {
    if (!permission) {
      requestPermission();
    }
  }, [permission, requestPermission]);

  const handleBarCodeScanned = ({ type, data }) => {
    // Stop scanning if stopScanning prop is true
    if (stopScanning) {
      console.log('🛑 Scanning stopped, ignoring barcode:', data);
      return;
    }

    const now = Date.now();

    // Debounce: prevent same barcode from being scanned multiple times in quick succession
    if (data === lastScannedRef.current && (now - lastScanTimeRef.current) < 2000) {
      console.log('🔄 Debouncing duplicate scan:', data);
      return;
    }

    console.log('Barcode scanned:', { type, data });

    // Update last scanned info
    lastScannedRef.current = data;
    lastScanTimeRef.current = now;

    // Call the callback with the scanned data
    if (onBarcodeScanned) {
      console.log('📞 Calling onBarcodeScanned callback with:', data);
      onBarcodeScanned(data);
    } else {
      console.log('❌ No onBarcodeScanned callback provided');
    }

    // Only set scanned state if we're showing UI (for the old scanner)
    if (showUI) {
      if (scanned) return; // Prevent multiple scans in UI mode
      setScanned(true);
      setIsScanning(false);
    }
  };

  const resetScanner = () => {
    setScanned(false);
    setIsScanning(true);
  };

  const handleClose = () => {
    if (onClose) {
      onClose();
    }
  };

  if (!permission) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={[styles.text, { color: colors.text }]}>Requesting camera permission...</Text>
      </View>
    );
  }

  if (!permission.granted) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <Ionicons name="camera-off" size={64} color={colors.error || '#ef4444'} />
        <Text style={[styles.text, { color: colors.text }]}>No access to camera</Text>
        <Text style={[styles.subText, { color: colors.textSecondary }]}>
          Camera permission is required to scan barcodes
        </Text>
        <TouchableOpacity
          style={[styles.button, { backgroundColor: colors.primary }]}
          onPress={requestPermission}
        >
          <Text style={styles.buttonText}>Grant Permission</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.button, { backgroundColor: colors.secondary, marginTop: 10 }]}
          onPress={handleClose}
        >
          <Text style={styles.buttonText}>Go Back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={[styles.container, style]}>
      <CameraView
        ref={cameraRef}
        style={styles.camera}
        facing="back"
        onBarcodeScanned={handleBarCodeScanned}
        barcodeScannerSettings={{
          barcodeTypes: ['qr', 'pdf417', 'code128', 'ean13', 'ean8', 'upc_a', 'upc_e', 'code39', 'code93'],
        }}
      >
        {showUI ? (
          <View style={styles.overlay}>
            {/* Header */}
            <View style={styles.header}>
              <TouchableOpacity
                style={[styles.headerButton, { backgroundColor: colors.card }]}
                onPress={handleClose}
              >
                <Ionicons name="close" size={24} color={colors.text} />
              </TouchableOpacity>
              <Text style={[styles.headerTitle, { color: colors.text }]}>
                Scan Barcode
              </Text>
              <View style={styles.headerButton} />
            </View>

            {/* Scanning Frame */}
            <View style={styles.scanFrame}>
              <View style={styles.cornerTL} />
              <View style={styles.cornerTR} />
              <View style={styles.cornerBL} />
              <View style={styles.cornerBR} />
            </View>

            {/* Instructions */}
            <View style={styles.instructions}>
              <Text style={[styles.instructionText, { color: colors.text }]}>
                Position the barcode within the frame
              </Text>
              <Text style={[styles.subInstructionText, { color: colors.textSecondary }]}>
                Hold steady for automatic scanning
              </Text>
            </View>

            {/* Bottom Controls */}
            <View style={styles.bottomControls}>
              {scanned && (
                <TouchableOpacity
                  style={[styles.scanAgainButton, { backgroundColor: colors.primary }]}
                  onPress={resetScanner}
                >
                  <Ionicons name="refresh" size={20} color="#fff" />
                  <Text style={styles.scanAgainText}>Scan Again</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        ) : null}
      </CameraView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  camera: {
    flex: 1,
  },
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 60,
    paddingBottom: 20,
  },
  headerButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '600',
  },
  scanFrame: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    width: 250,
    height: 250,
    marginLeft: -125,
    marginTop: -125,
  },
  cornerTL: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 30,
    height: 30,
    borderTopWidth: 3,
    borderLeftWidth: 3,
    borderColor: '#fff',
  },
  cornerTR: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: 30,
    height: 30,
    borderTopWidth: 3,
    borderRightWidth: 3,
    borderColor: '#fff',
  },
  cornerBL: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    width: 30,
    height: 30,
    borderBottomWidth: 3,
    borderLeftWidth: 3,
    borderColor: '#fff',
  },
  cornerBR: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 30,
    height: 30,
    borderBottomWidth: 3,
    borderRightWidth: 3,
    borderColor: '#fff',
  },
  instructions: {
    position: 'absolute',
    bottom: 120,
    left: 20,
    right: 20,
    alignItems: 'center',
  },
  instructionText: {
    fontSize: 16,
    fontWeight: '600',
    textAlign: 'center',
    marginBottom: 8,
  },
  subInstructionText: {
    fontSize: 14,
    textAlign: 'center',
  },
  bottomControls: {
    position: 'absolute',
    bottom: 40,
    left: 20,
    right: 20,
    alignItems: 'center',
  },
  scanAgainButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 25,
  },
  scanAgainText: {
    color: '#fff',
    fontWeight: '600',
    marginLeft: 8,
  },
  text: {
    fontSize: 16,
    textAlign: 'center',
    marginTop: 20,
  },
  subText: {
    fontSize: 14,
    textAlign: 'center',
    marginTop: 10,
    marginBottom: 30,
  },
  button: {
    paddingHorizontal: 30,
    paddingVertical: 15,
    borderRadius: 25,
  },
  buttonText: {
    color: '#fff',
    fontWeight: '600',
    fontSize: 16,
  },
});
