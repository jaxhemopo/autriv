import { supabase } from '../supabaseClient';
import * as ImageManipulator from 'expo-image-manipulator';

// Helper function to convert Blob to Base64
const blobToBase64 = (blob) => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const base64 = reader.result.split(',')[1]; // Remove data:image/jpeg;base64, prefix
      resolve(base64);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
};

// Helper function to convert Base64 to ArrayBuffer
const base64ToArrayBuffer = (base64) => {
  const binaryString = atob(base64);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes.buffer;
};

// Convert image URI to local file URI (handles iOS ph:// URIs)
// Convert image URI to local file URI (handles iOS ph:// URIs)
const convertImageToLocalUri = async (imageUri) => {
  try {
    if (__DEV__) console.log('Converting image URI:', imageUri);

    // Validate input
    if (!imageUri || typeof imageUri !== 'string') {
      throw new Error('Invalid image URI provided');
    }

    // Check if it's already a local file URI
    if (imageUri.startsWith('file://')) {
      if (__DEV__) console.log('Local file URI detected, proceeding to ensure JPEG format and resize...');
      // We DO NOT return here anymore; we fall through to ImageManipulator to force JPEG conversion + Resize
    }

    // Check if it's an iOS photo library URI
    if (imageUri.startsWith('ph://')) {
      if (__DEV__) console.log('iOS photo library URI detected, converting...');
    } else {
      if (__DEV__) console.log('Non-local URI detected, converting to local file...');
    }

    // Use ImageManipulator to convert to local file with better compression
    const manipResult = await ImageManipulator.manipulateAsync(
      imageUri,
      [{ resize: { width: 1024 } }], // Resize to max width 1024px to reduce size
      {
        compress: 0.7, // Reduce quality slightly to ensure smaller file size
        format: ImageManipulator.SaveFormat.JPEG
      }
    );

    if (__DEV__) console.log('Image converted to local URI:', manipResult.uri);

    // Validate the converted URI
    if (!manipResult.uri || typeof manipResult.uri !== 'string') {
      throw new Error('ImageManipulator returned invalid URI');
    }

    if (!manipResult.uri.startsWith('file://')) {
      throw new Error('Converted URI is not a local file URI');
    }

    return manipResult.uri;

  } catch (error) {
    console.error('Error converting image URI:', error);
    throw new Error(`Failed to convert image URI: ${error.message}`);
  }
};

// Upload image to Supabase storage
export const uploadImageToSupabase = async (imageUri, userId, mealId) => {
  try {
    if (__DEV__) console.log('Uploading image to Supabase:', { imageUri, userId, mealId });

    // Validate inputs
    if (!imageUri) {
      throw new Error('Image URI is required');
    }
    if (!userId) {
      throw new Error('User ID is required');
    }
    if (!mealId) {
      throw new Error('Meal ID is required');
    }

    // Convert image to local file URI first
    const localImageUri = await convertImageToLocalUri(imageUri);
    if (__DEV__) console.log('Using local image URI for upload (post-conversion):', localImageUri);

    // Validate local URI
    if (!localImageUri || typeof localImageUri !== 'string') {
      throw new Error('Invalid local image URI');
    }

    if (!localImageUri.startsWith('file://')) {
      throw new Error('Local URI is not a file:// URI');
    }

    // Convert image URI to blob
    if (__DEV__) console.log('Starting fetch for local URI:', localImageUri);
    const response = await fetch(localImageUri);
    if (__DEV__) console.log('Fetch response:', { ok: response.ok, status: response.status, statusText: response.statusText });

    if (!response.ok) {
      throw new Error(`Failed to fetch image: ${response.status} ${response.statusText}`);
    }

    if (__DEV__) console.log('Creating blob from response...');
    const blob = await response.blob();
    if (__DEV__) console.log('Image blob created:', {
      size: blob.size,
      type: blob.type,
      sizeInKB: Math.round(blob.size / 1024),
      sizeInMB: Math.round(blob.size / (1024 * 1024) * 100) / 100
    });

    // Enhanced blob validation
    if (!blob) {
      throw new Error('Blob creation failed - blob is null/undefined');
    }

    if (blob.size === 0) {
      console.error('❌ Blob is empty, aborting upload');
      throw new Error('Image blob is empty (0 bytes)');
    }

    if (blob.size < 1000) {
      console.warn('⚠️ Blob size is very small:', blob.size, 'bytes - this might indicate an issue');
    }

    if (__DEV__) console.log('✅ Blob validation passed - proceeding with upload');


    // Create unique filename
    const timestamp = new Date().getTime();
    // Force .jpg extension as we convert to JPEG
    const filename = `meal_${mealId}_${timestamp}.jpg`;
    const filePath = `${userId}/${filename}`;

    if (__DEV__) console.log('Uploading to path:', filePath);

    // Convert blob to base64, then to ArrayBuffer (React Native compatible)
    if (__DEV__) console.log('Converting blob to base64...');
    const base64 = await blobToBase64(blob);
    if (__DEV__) console.log('Base64 conversion complete, length:', base64.length);

    // Convert base64 to ArrayBuffer
    const arrayBuffer = base64ToArrayBuffer(base64);
    if (__DEV__) console.log('ArrayBuffer created, size:', arrayBuffer.byteLength, 'bytes');

    // Upload to Supabase storage using ArrayBuffer
    if (__DEV__) console.log('Uploading ArrayBuffer with size:', arrayBuffer.byteLength, 'bytes');
    const { data, error } = await supabase.storage
      .from('meal-images')
      .upload(filePath, arrayBuffer, {
        contentType: 'image/jpeg', // Force jpeg content type
        cacheControl: '3600',
        upsert: true
      });

    if (error) {
      console.error('Supabase upload error:', error);

      // Check if it's a bucket not found error
      if (error.message && error.message.includes('bucket') && error.message.includes('not found')) {
        throw new Error('Storage bucket "meal-images" not found. Please create this bucket in your Supabase dashboard under Storage.');
      }

      throw error;
    }

    if (__DEV__) console.log('Upload successful, data:', data);

    // Get public URL
    const { data: urlData } = supabase.storage
      .from('meal-images')
      .getPublicUrl(filePath);

    if (__DEV__) console.log('Image uploaded successfully:', urlData.publicUrl);

    // Verify the file exists
    const { data: listData, error: listError } = await supabase.storage
      .from('meal-images')
      .list(userId, { limit: 10 });

    if (listError) {
      if (__DEV__) console.warn('Could not verify file list:', listError);
    } else {
      if (__DEV__) console.log('Files in user directory:', listData);
    }

    return urlData.publicUrl;

  } catch (error) {
    console.error('Image upload failed:', error);
    throw error;
  }
};

// Test bucket configuration
export const testBucketConfiguration = async () => {
  try {
    if (__DEV__) console.log('Testing bucket configuration...');
    if (__DEV__) console.log('Supabase URL:', supabase.supabaseUrl);
    if (__DEV__) console.log('Supabase Key (first 10 chars):', supabase.supabaseKey?.substring(0, 10) + '...');

    // Test if bucket exists
    const { data: buckets, error: bucketsError } = await supabase.storage.listBuckets();

    if (bucketsError) {
      console.error('Error listing buckets:', bucketsError);
      return { success: false, error: 'Cannot access storage buckets' };
    }

    if (__DEV__) console.log('Available buckets:', buckets);
    if (__DEV__) console.log('Buckets error:', bucketsError);

    if (!buckets || buckets.length === 0) {
      if (__DEV__) console.log('No buckets found - this might indicate:');
      if (__DEV__) console.log('1. Wrong Supabase project');
      if (__DEV__) console.log('2. Wrong API key');
      if (__DEV__) console.log('3. No buckets created yet');
      return { success: false, error: 'No buckets found in project' };
    }

    if (__DEV__) console.log('All bucket names:', buckets.map(b => b.name));

    const mealImagesBucket = buckets.find(bucket => bucket.name === 'meal-images');

    if (!mealImagesBucket) {
      console.error('meal-images bucket not found. Available buckets:', buckets.map(b => b.name));
      return { success: false, error: 'meal-images bucket not found' };
    }

    if (__DEV__) console.log('meal-images bucket found:', mealImagesBucket);

    // Test bucket permissions
    const { data: testList, error: testError } = await supabase.storage
      .from('meal-images')
      .list('', { limit: 1 });

    if (testError) {
      console.error('Error testing bucket access:', testError);
      return { success: false, error: 'Cannot access meal-images bucket' };
    }

    if (__DEV__) console.log('Bucket access test successful');
    return { success: true, bucket: mealImagesBucket };

  } catch (error) {
    console.error('Bucket configuration test failed:', error);
    return { success: false, error: error.message };
  }
};

// Upload profile image to Supabase storage
export const uploadProfileImage = async (imageUri, userId) => {
  try {
    if (__DEV__) console.log('Uploading profile image to Supabase:', { imageUri, userId });

    // Validate inputs
    if (!imageUri) {
      throw new Error('Image URI is required');
    }
    if (!userId) {
      throw new Error('User ID is required');
    }

    // Convert image to local file URI first
    const localImageUri = await convertImageToLocalUri(imageUri);
    if (__DEV__) console.log('Using local image URI for upload:', localImageUri);

    // Validate local URI
    if (!localImageUri || typeof localImageUri !== 'string') {
      throw new Error('Invalid local image URI');
    }

    if (!localImageUri.startsWith('file://')) {
      throw new Error('Local URI is not a file:// URI');
    }

    // Convert image URI to blob
    const response = await fetch(localImageUri);

    if (!response.ok) {
      throw new Error(`Failed to fetch image: ${response.status} ${response.statusText}`);
    }

    const blob = await response.blob();

    if (!blob || blob.size === 0) {
      throw new Error('Image blob is empty');
    }

    // Create unique filename (use user ID as filename, will overwrite previous)
    const filename = `profile_${userId}.jpg`;
    const filePath = `${userId}/${filename}`;

    if (__DEV__) console.log('Uploading to path:', filePath);

    // Convert blob to base64, then to ArrayBuffer
    const base64 = await blobToBase64(blob);
    const arrayBuffer = base64ToArrayBuffer(base64);

    // Upload to Supabase storage using ArrayBuffer
    const { data, error } = await supabase.storage
      .from('profile-images')
      .upload(filePath, arrayBuffer, {
        contentType: blob.type || 'image/jpeg',
        cacheControl: '3600',
        upsert: true // Overwrite existing profile image
      });

    if (error) {
      console.error('Supabase upload error:', error);

      if (error.message && error.message.includes('bucket') && error.message.includes('not found')) {
        throw new Error('Storage bucket "profile-images" not found. Please create this bucket in your Supabase dashboard under Storage.');
      }

      throw error;
    }

    if (__DEV__) console.log('Upload successful, data:', data);

    // Get public URL
    const { data: urlData } = supabase.storage
      .from('profile-images')
      .getPublicUrl(filePath);

    if (__DEV__) console.log('Profile image uploaded successfully:', urlData.publicUrl);

    return urlData.publicUrl;

  } catch (error) {
    console.error('Profile image upload failed:', error);
    throw error;
  }
};

// Upload multiple images and return URLs
export const uploadImagesForMeal = async (images, userId, mealId) => {
  try {
    if (__DEV__) console.log('=== UPLOAD IMAGES FOR MEAL ===');
    if (__DEV__) console.log('User ID:', userId);
    if (__DEV__) console.log('Meal ID:', mealId);

    if (!images || images.length === 0) {
      if (__DEV__) console.log('No images to upload');
      return [];
    }

    // Test bucket configuration first
    const bucketTest = await testBucketConfiguration();
    if (!bucketTest.success) {
      throw new Error(`Bucket configuration issue: ${bucketTest.error}`);
    }

    const uploadPromises = images.map((image, index) => {
      if (__DEV__) console.log(`Uploading image ${index + 1}/${images.length}:`, image);
      return uploadImageToSupabase(image.uri, userId, mealId);
    });

    const imageUrls = await Promise.all(uploadPromises);
    if (__DEV__) console.log('All images uploaded successfully:', imageUrls);
    return imageUrls;

  } catch (error) {
    console.error('Failed to upload images:', error);
    throw error;
  }
}; 