package com.fiun.app;

import android.content.ContentResolver;
import android.content.Context;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Matrix;
import android.media.ExifInterface;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.Build;
import android.provider.OpenableColumns;
import android.util.Base64;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.PickVisualMediaRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import com.getcapacitor.FileUtils;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Selector de la galería para el chat.
 *
 * El plugin de cámara (IONCAMR) decodifica la foto elegida a resolución
 * completa solo para generar una miniatura y leer su resolución. Con fotos
 * gigantes (por ejemplo 12000x6752) eso reserva cientos de MB antes de abrir
 * la vista previa. Aquí se copia el archivo original byte a byte y solo se
 * decodifica una miniatura reducida con inSampleSize; la imagen original
 * queda intacta para poder enviarla en calidad original.
 */
@CapacitorPlugin(name = "FiunGallery")
public class FiunGalleryPlugin extends Plugin {

    private static final int MAX_SELECTION = 10;
    private static final int THUMBNAIL_MAX_SIDE = 512;
    private static final int THUMBNAIL_QUALITY = 70;
    private static final int VIDEO_THUMBNAIL_MAX_SIDE = 320;
    private static final String CACHE_DIR = "fiun_gallery";
    private static final String CANCELLED_MESSAGE = "User cancelled photos app";

    private ActivityResultLauncher<PickVisualMediaRequest> pickerLauncher;
    private final ExecutorService executor =
        Executors.newSingleThreadExecutor();
    private PluginCall pendingCall;

    @Override
    public void load() {
        pickerLauncher = getBridge().registerForActivityResult(
            new ActivityResultContracts.PickMultipleVisualMedia(
                MAX_SELECTION
            ),
            uris -> handlePickerResult(uris)
        );
    }

    @PluginMethod
    public void pickMedia(PluginCall call) {
        if (pendingCall != null) {
            call.reject("Ya hay una selección de galería en curso.");
            return;
        }

        pendingCall = call;

        try {
            PickVisualMediaRequest request =
                new PickVisualMediaRequest.Builder()
                    .setMediaType(
                        ActivityResultContracts.PickVisualMedia.ImageAndVideo.INSTANCE
                    )
                    .build();
            pickerLauncher.launch(request);
        } catch (Exception error) {
            pendingCall = null;
            call.reject("No se pudo abrir la galería.");
        }
    }

    private void handlePickerResult(List<Uri> uris) {
        PluginCall call = pendingCall;
        pendingCall = null;
        if (call == null) return;

        if (uris == null || uris.isEmpty()) {
            call.reject(CANCELLED_MESSAGE, "OS-PLUG-CAMR-0020");
            return;
        }

        int limit = call.getInt("limit", MAX_SELECTION);
        int maxItems = Math.min(
            MAX_SELECTION,
            Math.max(1, limit > 0 ? limit : MAX_SELECTION)
        );
        List<Uri> selected = new ArrayList<>(
            uris.subList(0, Math.min(uris.size(), maxItems))
        );

        executor.execute(() -> processSelection(call, selected));
    }

    private void processSelection(PluginCall call, List<Uri> uris) {
        try {
            Context context = getContext();
            File cacheDirectory = new File(context.getCacheDir(), CACHE_DIR);
            if (!cacheDirectory.exists()) cacheDirectory.mkdirs();
            cleanupOldFiles(cacheDirectory);

            JSArray photos = new JSArray();
            long stamp = System.currentTimeMillis();
            int index = 0;
            for (Uri uri : uris) {
                try {
                    JSObject item = processUri(
                        context,
                        cacheDirectory,
                        uri,
                        stamp,
                        index
                    );
                    if (item != null) {
                        photos.put(item);
                        index += 1;
                    }
                } catch (Exception ignored) {
                    // Si un elemento falla se omite y se conservan los demás.
                }
            }

            if (photos.length() == 0) {
                rejectOnUi(call, "No se pudo leer la selección de la galería.");
                return;
            }

            JSObject result = new JSObject();
            result.put("results", photos);
            resolveOnUi(call, result);
        } catch (Exception error) {
            rejectOnUi(call, "No se pudo abrir la galería.");
        }
    }

    private JSObject processUri(
        Context context,
        File cacheDirectory,
        Uri uri,
        long stamp,
        int index
    ) throws IOException {
        ContentResolver resolver = context.getContentResolver();
        String mimeType = resolver.getType(uri);
        String displayName = queryDisplayName(resolver, uri);
        String extension = resolveExtension(displayName, mimeType);
        boolean isVideo = isVideoMedia(mimeType, extension);

        File file = copyToCache(
            context,
            resolver,
            uri,
            cacheDirectory,
            displayName,
            extension,
            stamp,
            index
        );
        if (file == null) return null;

        JSObject item = new JSObject();
        item.put("type", isVideo ? 1 : 0);
        item.put("uri", file.getAbsolutePath());
        item.put("saved", false);
        item.put(
            "webPath",
            FileUtils.getPortablePath(
                context,
                getBridge().getLocalUrl(),
                Uri.fromFile(file)
            )
        );

        JSObject metadata = new JSObject();
        metadata.put("size", file.length());
        metadata.put("format", extension);

        if (isVideo) {
            item.put("thumbnail", extractVideoThumbnail(file));
            readVideoMetadata(file, metadata);
        } else {
            String thumbnail = extractImageThumbnail(file);
            item.put("thumbnail", thumbnail);
            readImageMetadata(file, metadata);
        }

        item.put("metadata", metadata);
        return item;
    }

    private File copyToCache(
        Context context,
        ContentResolver resolver,
        Uri uri,
        File cacheDirectory,
        String displayName,
        String extension,
        long stamp,
        int index
    ) throws IOException {
        String safeName = sanitizeName(displayName);
        if (safeName.isEmpty()) safeName = "media." + extension;
        else if (!safeName.toLowerCase(Locale.ROOT).contains(".")) {
            safeName = safeName + "." + extension;
        }

        File target = new File(
            cacheDirectory,
            stamp + "_" + index + "_" + safeName
        );

        InputStream input = resolver.openInputStream(uri);
        if (input == null) return null;
        try (InputStream in = input; OutputStream out = new FileOutputStream(target)) {
            byte[] buffer = new byte[64 * 1024];
            int read;
            while ((read = in.read(buffer)) != -1) {
                out.write(buffer, 0, read);
            }
            out.flush();
        } catch (IOException error) {
            if (target.exists()) target.delete();
            throw error;
        }
        return target;
    }

    private String queryDisplayName(ContentResolver resolver, Uri uri) {
        Cursor cursor = null;
        try {
            cursor = resolver.query(
                uri,
                new String[] { OpenableColumns.DISPLAY_NAME },
                null,
                null,
                null
            );
            if (cursor != null && cursor.moveToFirst()) {
                int column = cursor.getColumnIndex(
                    OpenableColumns.DISPLAY_NAME
                );
                if (column >= 0) {
                    String value = cursor.getString(column);
                    if (value != null && !value.trim().isEmpty()) {
                        return value.trim();
                    }
                }
            }
        } catch (Exception ignored) {
            // Algunos proveedores no exponen el nombre; se usa uno genérico.
        } finally {
            if (cursor != null) {
                try {
                    cursor.close();
                } catch (Exception ignored) {}
            }
        }
        return "media";
    }

    private String sanitizeName(String name) {
        if (name == null) return "";
        String clean = name.replaceAll("[^A-Za-z0-9._-]", "_");
        while (clean.startsWith(".")) clean = clean.substring(1);
        return clean;
    }

    private String resolveExtension(String displayName, String mimeType) {
        String lowerMime = mimeType == null
            ? ""
            : mimeType.toLowerCase(Locale.ROOT).split(";")[0].trim();
        String ext = "";
        int dot = displayName == null ? -1 : displayName.lastIndexOf('.');
        if (dot >= 0 && dot < displayName.length() - 1) {
            ext = displayName.substring(dot + 1).toLowerCase(Locale.ROOT);
        }
        if (isSupportedExtension(ext)) return ext;

        switch (lowerMime) {
            case "image/jpeg":
            case "image/jpg":
                return "jpg";
            case "image/png":
                return "png";
            case "image/webp":
                return "webp";
            case "image/gif":
                return "gif";
            case "image/heic":
                return "heic";
            case "image/heif":
                return "heif";
            case "video/mp4":
                return "mp4";
            case "video/webm":
                return "webm";
            case "video/quicktime":
                return "mov";
            case "video/3gpp":
                return "3gp";
            case "video/x-matroska":
                return "mkv";
            case "video/ogg":
                return "ogv";
            default:
                return lowerMime.startsWith("video/") ? "mp4" : "jpg";
        }
    }

    private boolean isSupportedExtension(String ext) {
        return (
            ext.equals("jpg") ||
            ext.equals("jpeg") ||
            ext.equals("png") ||
            ext.equals("webp") ||
            ext.equals("gif") ||
            ext.equals("heic") ||
            ext.equals("heif") ||
            ext.equals("mp4") ||
            ext.equals("m4v") ||
            ext.equals("webm") ||
            ext.equals("mov") ||
            ext.equals("3gp") ||
            ext.equals("mkv") ||
            ext.equals("ogv")
        );
    }

    private boolean isVideoMedia(String mimeType, String extension) {
        String mime = mimeType == null
            ? ""
            : mimeType.toLowerCase(Locale.ROOT);
        if (mime.startsWith("video/")) return true;
        if (mime.startsWith("image/")) return false;
        return (
            extension.equals("mp4") ||
            extension.equals("m4v") ||
            extension.equals("webm") ||
            extension.equals("mov") ||
            extension.equals("3gp") ||
            extension.equals("mkv") ||
            extension.equals("ogv")
        );
    }

    private void readImageMetadata(File file, JSObject metadata) {
        BitmapFactory.Options bounds = new BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        BitmapFactory.decodeFile(file.getAbsolutePath(), bounds);
        if (bounds.outWidth > 0 && bounds.outHeight > 0) {
            metadata.put(
                "resolution",
                bounds.outWidth + "x" + bounds.outHeight
            );
        }
    }

    private String extractImageThumbnail(File file) {
        Bitmap bitmap = null;
        try {
            BitmapFactory.Options bounds = new BitmapFactory.Options();
            bounds.inJustDecodeBounds = true;
            BitmapFactory.decodeFile(file.getAbsolutePath(), bounds);
            int width = bounds.outWidth;
            int height = bounds.outHeight;
            if (width <= 0 || height <= 0) return "";

            int sampleSize = 1;
            while (
                Math.max(width, height) / sampleSize > THUMBNAIL_MAX_SIDE
            ) {
                sampleSize *= 2;
            }

            BitmapFactory.Options options = new BitmapFactory.Options();
            options.inSampleSize = sampleSize;
            options.inPreferredConfig = Bitmap.Config.RGB_565;
            bitmap = BitmapFactory.decodeFile(
                file.getAbsolutePath(),
                options
            );
            if (bitmap == null) return "";

            int rotation = readImageRotation(file.getAbsolutePath());
            if (rotation != 0) {
                Matrix matrix = new Matrix();
                matrix.postRotate(rotation);
                Bitmap rotated = Bitmap.createBitmap(
                    bitmap,
                    0,
                    0,
                    bitmap.getWidth(),
                    bitmap.getHeight(),
                    matrix,
                    true
                );
                if (rotated != null && rotated != bitmap) {
                    bitmap.recycle();
                    bitmap = rotated;
                }
            }

            return bitmapToBase64(bitmap);
        } catch (Exception ignored) {
            return "";
        } finally {
            if (bitmap != null && !bitmap.isRecycled()) bitmap.recycle();
        }
    }

    private int readImageRotation(String path) {
        try {
            ExifInterface exif = new ExifInterface(path);
            int orientation = exif.getAttributeInt(
                ExifInterface.TAG_ORIENTATION,
                ExifInterface.ORIENTATION_NORMAL
            );
            if (orientation == ExifInterface.ORIENTATION_ROTATE_90) {
                return 90;
            }
            if (orientation == ExifInterface.ORIENTATION_ROTATE_180) {
                return 180;
            }
            if (orientation == ExifInterface.ORIENTATION_ROTATE_270) {
                return 270;
            }
        } catch (Exception ignored) {}
        return 0;
    }

    private void readVideoMetadata(File file, JSObject metadata) {
        MediaMetadataRetriever retriever = new MediaMetadataRetriever();
        try {
            retriever.setDataSource(file.getAbsolutePath());
            String width = retriever.extractMetadata(
                MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH
            );
            String height = retriever.extractMetadata(
                MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT
            );
            String duration = retriever.extractMetadata(
                MediaMetadataRetriever.METADATA_KEY_DURATION
            );
            if (width != null && height != null) {
                metadata.put("resolution", width + "x" + height);
            }
            if (duration != null) {
                try {
                    long ms = Long.parseLong(duration);
                    metadata.put("duration", Math.round(ms / 1000.0));
                } catch (NumberFormatException ignored) {}
            }
        } catch (Exception ignored) {
            // Metadatos opcionales: el vídeo se conserva igualmente.
        } finally {
            try {
                retriever.release();
            } catch (Exception ignored) {}
        }
    }

    private String extractVideoThumbnail(File file) {
        MediaMetadataRetriever retriever = new MediaMetadataRetriever();
        Bitmap frame = null;
        Bitmap scaled = null;
        try {
            retriever.setDataSource(file.getAbsolutePath());
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
                frame = retriever.getScaledFrameAtTime(
                    0,
                    MediaMetadataRetriever.OPTION_CLOSEST_SYNC,
                    VIDEO_THUMBNAIL_MAX_SIDE,
                    VIDEO_THUMBNAIL_MAX_SIDE
                );
            } else {
                frame = retriever.getFrameAtTime(
                    0,
                    MediaMetadataRetriever.OPTION_CLOSEST_SYNC
                );
            }
            if (frame == null) return "";

            int width = frame.getWidth();
            int height = frame.getHeight();
            int maxSide = Math.max(width, height);
            if (maxSide > VIDEO_THUMBNAIL_MAX_SIDE) {
                float ratio =
                    VIDEO_THUMBNAIL_MAX_SIDE / (float) maxSide;
                scaled = Bitmap.createScaledBitmap(
                    frame,
                    Math.max(1, Math.round(width * ratio)),
                    Math.max(1, Math.round(height * ratio)),
                    true
                );
            }
            return bitmapToBase64(scaled != null ? scaled : frame);
        } catch (Exception ignored) {
            return "";
        } finally {
            if (scaled != null && !scaled.isRecycled()) scaled.recycle();
            if (frame != null && !frame.isRecycled()) frame.recycle();
            try {
                retriever.release();
            } catch (Exception ignored) {}
        }
    }

    private String bitmapToBase64(Bitmap bitmap) {
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        if (
            !bitmap.compress(
                Bitmap.CompressFormat.JPEG,
                THUMBNAIL_QUALITY,
                output
            )
        ) {
            return "";
        }
        return Base64.encodeToString(
            output.toByteArray(),
            Base64.NO_WRAP
        );
    }

    private void cleanupOldFiles(File directory) {
        try {
            long cutoff = System.currentTimeMillis() - 24L * 60L * 60L * 1000L;
            File[] files = directory.listFiles();
            if (files == null) return;
            for (File file : files) {
                if (file.isFile() && file.lastModified() < cutoff) {
                    file.delete();
                }
            }
        } catch (Exception ignored) {}
    }

    private void resolveOnUi(PluginCall call, JSObject result) {
        getActivity().runOnUiThread(() -> call.resolve(result));
    }

    private void rejectOnUi(PluginCall call, String message) {
        getActivity().runOnUiThread(() -> call.reject(message));
    }

    @Override
    protected void handleOnDestroy() {
        executor.shutdownNow();
        pendingCall = null;
        super.handleOnDestroy();
    }
}
