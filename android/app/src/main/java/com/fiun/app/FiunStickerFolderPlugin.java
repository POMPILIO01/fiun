package com.fiun.app;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.UriPermission;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.util.Log;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import com.getcapacitor.FileUtils;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Carpeta vinculada de stickers (solo una configuración).
 *
 * Usa el selector de carpetas del sistema (ACTION_OPEN_DOCUMENT_TREE) y guarda
 * el permiso persistente con takePersistableUriPermission para volver a listar
 * los .webp, .gif y .png en aperturas siguientes sin pedir navegación otra vez.
 *
 * Pensado para teléfonos de gama baja:
 * - solo lee metadatos del árbol de documentos (sin decodificar imágenes);
 * - pagina los resultados (máximo 60 por página) para no saturar la WebView;
 * - copia byte a byte únicamente la página solicitada a la caché privada, sin
 *   pasar por BitmapFactory, canvas ni recomprimir, así los GIF y WebP
 *   animados conservan todos sus fotogramas y su content-type real;
 * - mantiene la caché acotada por número de archivos y por bytes.
 */
@CapacitorPlugin(name = "FiunStickerFolder")
public class FiunStickerFolderPlugin extends Plugin {

    private static final String TAG = "FiunStickerFolder";
    private static final String PREFS_NAME = "fiun_sticker_folder";
    private static final String KEY_TREE_URI = "tree_uri";
    private static final String CACHE_DIR = "fiun_sticker_folder";

    private static final int DEFAULT_PAGE_SIZE = 40;
    private static final int MAX_PAGE_SIZE = 60;
    private static final int MAX_SCAN_ITEMS = 2000;
    private static final int MAX_CACHED_FILES = 220;
    private static final long MAX_CACHE_BYTES = 64L * 1024 * 1024;
    private static final long MAX_STICKER_BYTES = 15L * 1024 * 1024;
    private static final int COPY_BUFFER_SIZE = 64 * 1024;

    private ActivityResultLauncher<Uri> folderLauncher;
    private final ExecutorService executor =
        Executors.newSingleThreadExecutor();
    private PluginCall pendingPickCall;
    private int pendingOffset = 0;
    private int pendingLimit = DEFAULT_PAGE_SIZE;

    @Override
    public void load() {
        folderLauncher = getBridge().registerForActivityResult(
            new ActivityResultContracts.OpenDocumentTree(),
            uri -> handleFolderPicked(uri)
        );
    }

    /** Abre el selector de carpetas del sistema y vincula la elegida. */
    @PluginMethod
    public void pickFolder(PluginCall call) {
        if (pendingPickCall != null) {
            call.reject("Ya hay una selección de carpeta en curso.");
            return;
        }

        pendingPickCall = call;
        pendingOffset = Math.max(0, call.getInt("offset", 0));
        pendingLimit = clampLimit(call.getInt("limit", DEFAULT_PAGE_SIZE));

        try {
            folderLauncher.launch(null);
        } catch (Exception error) {
            pendingPickCall = null;
            call.reject("No se pudo abrir el selector de carpetas.");
        }
    }

    private void handleFolderPicked(Uri treeUri) {
        PluginCall call = pendingPickCall;
        pendingPickCall = null;
        if (call == null) return;

        if (treeUri == null) {
            call.reject("No se eligió ninguna carpeta.", "CANCELLED");
            return;
        }

        final int offset = pendingOffset;
        final int limit = pendingLimit;

        executor.execute(() -> {
            Context context = getContext();
            if (context == null) {
                rejectOnUi(call, "La aplicación no está disponible.");
                return;
            }

            try {
                ContentResolver resolver = context.getContentResolver();
                SharedPreferences prefs = getPrefs(context);
                String previous = prefs.getString(KEY_TREE_URI, null);

                resolver.takePersistableUriPermission(
                    treeUri,
                    Intent.FLAG_GRANT_READ_URI_PERMISSION
                );

                if (previous != null && !previous.equals(treeUri.toString())) {
                    releaseTreePermission(resolver, Uri.parse(previous));
                    deleteCacheDir(context);
                }

                prefs
                    .edit()
                    .putString(KEY_TREE_URI, treeUri.toString())
                    .apply();

                JSObject result = listFolderInternal(
                    context,
                    treeUri,
                    offset,
                    limit,
                    true
                );
                resolveOnUi(call, result);
            } catch (SecurityException error) {
                Log.w(TAG, "Permiso persistente rechazado", error);
                rejectOnUi(
                    call,
                    "La carpeta no permite guardar un permiso persistente."
                );
            } catch (Exception error) {
                Log.w(TAG, "No se pudo leer la carpeta elegida", error);
                rejectOnUi(call, "No se pudo leer la carpeta de stickers.");
            }
        });
    }

    /** Devuelve la página de stickers de la carpeta vinculada, si existe. */
    @PluginMethod
    public void getLinkedFolder(PluginCall call) {
        final int offset = Math.max(0, call.getInt("offset", 0));
        final int limit = clampLimit(call.getInt("limit", DEFAULT_PAGE_SIZE));

        executor.execute(() -> {
            Context context = getContext();
            if (context == null) {
                rejectOnUi(call, "La aplicación no está disponible.");
                return;
            }

            SharedPreferences prefs = getPrefs(context);
            String saved = prefs.getString(KEY_TREE_URI, null);

            if (saved == null || saved.trim().isEmpty()) {
                deleteCacheDir(context);
                resolveOnUi(call, unlinkedPayload(false));
                return;
            }

            Uri treeUri = Uri.parse(saved);
            ContentResolver resolver = context.getContentResolver();

            if (!hasPersistedReadPermission(resolver, treeUri)) {
                prefs.edit().remove(KEY_TREE_URI).apply();
                deleteCacheDir(context);
                resolveOnUi(call, unlinkedPayload(true));
                return;
            }

            try {
                JSObject result = listFolderInternal(
                    context,
                    treeUri,
                    offset,
                    limit,
                    false
                );
                resolveOnUi(call, result);
            } catch (SecurityException error) {
                Log.w(TAG, "Permiso de carpeta caducado", error);
                prefs.edit().remove(KEY_TREE_URI).apply();
                deleteCacheDir(context);
                resolveOnUi(call, unlinkedPayload(true));
            } catch (Exception error) {
                Log.w(TAG, "No se pudo leer la carpeta vinculada", error);
                rejectOnUi(call, "No se pudo leer la carpeta vinculada.");
            }
        });
    }

    /** Quita la carpeta vinculada y libera el permiso persistente. */
    @PluginMethod
    public void unlinkFolder(PluginCall call) {
        executor.execute(() -> {
            Context context = getContext();
            if (context == null) {
                rejectOnUi(call, "La aplicación no está disponible.");
                return;
            }

            SharedPreferences prefs = getPrefs(context);
            String saved = prefs.getString(KEY_TREE_URI, null);

            if (saved != null && !saved.trim().isEmpty()) {
                releaseTreePermission(
                    context.getContentResolver(),
                    Uri.parse(saved)
                );
            }

            prefs.edit().remove(KEY_TREE_URI).apply();
            deleteCacheDir(context);
            resolveOnUi(call, unlinkedPayload(false));
        });
    }

    private JSObject listFolderInternal(
        Context context,
        Uri treeUri,
        int offset,
        int limit,
        boolean pickName
    ) throws Exception {
        ContentResolver resolver = context.getContentResolver();
        String treeDocumentId = DocumentsContract.getTreeDocumentId(treeUri);
        Uri childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(
            treeUri,
            treeDocumentId
        );

        String[] projection = new String[] {
            DocumentsContract.Document.COLUMN_DOCUMENT_ID,
            DocumentsContract.Document.COLUMN_DISPLAY_NAME,
            DocumentsContract.Document.COLUMN_MIME_TYPE,
            DocumentsContract.Document.COLUMN_SIZE,
            DocumentsContract.Document.COLUMN_LAST_MODIFIED,
        };

        List<FolderEntry> entries = new ArrayList<>();
        Cursor cursor = null;

        try {
            cursor = resolver.query(
                childrenUri,
                projection,
                null,
                null,
                null
            );

            if (cursor != null) {
                int idIndex = cursor.getColumnIndex(
                    DocumentsContract.Document.COLUMN_DOCUMENT_ID
                );
                int nameIndex = cursor.getColumnIndex(
                    DocumentsContract.Document.COLUMN_DISPLAY_NAME
                );
                int mimeIndex = cursor.getColumnIndex(
                    DocumentsContract.Document.COLUMN_MIME_TYPE
                );
                int sizeIndex = cursor.getColumnIndex(
                    DocumentsContract.Document.COLUMN_SIZE
                );
                int modifiedIndex = cursor.getColumnIndex(
                    DocumentsContract.Document.COLUMN_LAST_MODIFIED
                );

                while (
                    entries.size() < MAX_SCAN_ITEMS && cursor.moveToNext()
                ) {
                    String documentId = idIndex >= 0
                        ? cursor.getString(idIndex)
                        : null;
                    if (documentId == null || documentId.isEmpty()) continue;

                    String mime = mimeIndex >= 0
                        ? cursor.getString(mimeIndex)
                        : null;
                    if (
                        DocumentsContract.Document.MIME_TYPE_DIR.equals(mime)
                    ) {
                        continue;
                    }

                    String displayName = nameIndex >= 0
                        ? cursor.getString(nameIndex)
                        : null;
                    if (displayName == null || displayName.trim().isEmpty()) {
                        displayName = "sticker";
                    }

                    String extension = resolveStickerExtension(
                        displayName,
                        mime
                    );
                    if (extension.isEmpty()) continue;

                    long size = sizeIndex >= 0 ? cursor.getLong(sizeIndex) : -1;
                    if (size > MAX_STICKER_BYTES) continue;

                    long modified = modifiedIndex >= 0
                        ? cursor.getLong(modifiedIndex)
                        : 0;

                    entries.add(
                        new FolderEntry(
                            documentId,
                            displayName,
                            extension,
                            mimeForExtension(extension),
                            size,
                            modified
                        )
                    );
                }
            }
        } finally {
            if (cursor != null) {
                try {
                    cursor.close();
                } catch (Exception ignored) {}
            }
        }

        entries.sort(
            Comparator.comparing(
                entry -> entry.name.toLowerCase(Locale.ROOT),
                String::compareTo
            )
        );

        int total = entries.size();
        int from = Math.min(Math.max(0, offset), total);
        int safeLimit = clampLimit(limit);
        int to = Math.min(total, from + safeLimit);

        File cacheDir = new File(context.getCacheDir(), CACHE_DIR);
        if (!cacheDir.exists() && !cacheDir.mkdirs()) {
            throw new Exception("No se pudo preparar la caché de stickers.");
        }

        // Nombres exactos que corresponden al árbol actual: cualquier otro
        // archivo de la caché es huérfano (sticker borrado, versión anterior
        // o carpeta desvinculada) y se depura al terminar el listado.
        Set<String> validCacheNames = new HashSet<>();
        for (FolderEntry entry : entries) {
            validCacheNames.add(buildCacheFileName(entry));
        }

        JSArray items = new JSArray();

        for (int index = from; index < to; index++) {
            FolderEntry entry = entries.get(index);
            try {
                File cached = cacheEntry(context, resolver, treeUri, entry);
                if (cached == null) continue;

                JSObject item = new JSObject();
                item.put("id", entry.documentId);
                item.put("name", entry.name);
                item.put("mimeType", entry.mimeType);
                item.put("size", cached.length());
                item.put("modifiedAt", entry.modified);
                item.put(
                    "url",
                    FileUtils.getPortablePath(
                        context,
                        getBridge().getLocalUrl(),
                        Uri.fromFile(cached)
                    )
                );
                item.put(
                    "nativeUri",
                    DocumentsContract
                        .buildDocumentUriUsingTree(treeUri, entry.documentId)
                        .toString()
                );
                items.put(item);
            } catch (Exception error) {
                Log.w(TAG, "Se omite un sticker ilegible de la carpeta", error);
            }
        }

        pruneCache(cacheDir, validCacheNames);

        JSObject result = new JSObject();
        result.put("linked", true);
        result.put("name", queryFolderName(resolver, treeUri));
        result.put("offset", from);
        result.put("total", total);
        result.put("nextOffset", to);
        result.put("hasMore", to < total);
        result.put("items", items);
        return result;
    }

    private File cacheEntry(
        Context context,
        ContentResolver resolver,
        Uri treeUri,
        FolderEntry entry
    ) throws Exception {
        File cacheDir = new File(context.getCacheDir(), CACHE_DIR);
        if (!cacheDir.exists() && !cacheDir.mkdirs()) {
            throw new Exception("No se pudo preparar la caché de stickers.");
        }

        File target = new File(cacheDir, buildCacheFileName(entry));

        if (target.exists() && target.isFile() && target.length() > 0) {
            target.setLastModified(System.currentTimeMillis());
            return target;
        }

        Uri documentUri = DocumentsContract.buildDocumentUriUsingTree(
            treeUri,
            entry.documentId
        );

        InputStream input = resolver.openInputStream(documentUri);
        if (input == null) return null;

        File part = new File(target.getAbsolutePath() + ".part");
        long copied = 0;
        try (
            InputStream source = input;
            OutputStream output = new FileOutputStream(part)
        ) {
            byte[] buffer = new byte[COPY_BUFFER_SIZE];
            int read;
            while ((read = source.read(buffer)) != -1) {
                copied += read;
                if (copied > MAX_STICKER_BYTES) {
                    throw new Exception("Sticker demasiado grande.");
                }
                output.write(buffer, 0, read);
            }
            output.flush();
        } catch (Exception error) {
            if (part.exists()) part.delete();
            throw error;
        }

        if (target.exists()) target.delete();
        if (!part.renameTo(target)) {
            part.delete();
            throw new Exception("No se pudo guardar el sticker en caché.");
        }

        return target;
    }

    private String buildCacheFileName(FolderEntry entry) {
        String safeBase = entry.name.replaceAll("[^A-Za-z0-9._-]", "_");
        if (safeBase.length() > 48) safeBase = safeBase.substring(0, 48);
        String key = UUID
            .nameUUIDFromBytes(entry.documentId.getBytes(StandardCharsets.UTF_8))
            .toString();
        return key + "_" + entry.size + "_" + entry.modified + "_" + safeBase;
    }

    private void pruneCache(File directory, Set<String> validNames) {
        try {
            File[] files = directory.listFiles();
            if (files == null || files.length == 0) return;

            List<File> entries = new ArrayList<>();
            long totalBytes = 0;

            for (File file : files) {
                if (!file.isFile()) continue;
                String name = file.getName();
                // El ejecutor es de un solo hilo: al llegar aquí no hay copias
                // en curso, así que cualquier .part es basura de un fallo.
                if (
                    name.endsWith(".part") ||
                    (validNames != null && !validNames.contains(name))
                ) {
                    file.delete();
                    continue;
                }
                entries.add(file);
                totalBytes += file.length();
            }

            entries.sort(
                Comparator
                    .comparingLong(File::lastModified)
                    .thenComparing(File::getName)
            );

            int index = 0;
            while (
                index < entries.size() &&
                (entries.size() - index > MAX_CACHED_FILES ||
                    totalBytes > MAX_CACHE_BYTES)
            ) {
                File oldest = entries.get(index);
                long size = oldest.length();
                if (oldest.delete()) {
                    totalBytes -= size;
                }
                index += 1;
            }
        } catch (Exception ignored) {
            // La limpieza es oportunista y no debe romper el listado.
        }
    }

    private void deleteCacheDir(Context context) {
        try {
            File dir = new File(context.getCacheDir(), CACHE_DIR);
            deleteRecursively(dir);
        } catch (Exception ignored) {}
    }

    private void deleteRecursively(File file) {
        if (file == null || !file.exists()) return;
        File[] children = file.listFiles();
        if (children != null) {
            for (File child : children) deleteRecursively(child);
        }
        file.delete();
    }

    private String queryFolderName(ContentResolver resolver, Uri treeUri) {
        String fallback = "Carpeta vinculada";
        try {
            Uri treeDocumentUri = DocumentsContract.buildDocumentUriUsingTree(
                treeUri,
                DocumentsContract.getTreeDocumentId(treeUri)
            );
            Cursor cursor = null;
            try {
                cursor = resolver.query(
                    treeDocumentUri,
                    new String[] {
                        DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                    },
                    null,
                    null,
                    null
                );
                if (cursor != null && cursor.moveToFirst()) {
                    String name = cursor.getString(0);
                    if (name != null && !name.trim().isEmpty()) {
                        return name.trim();
                    }
                }
            } finally {
                if (cursor != null) {
                    try {
                        cursor.close();
                    } catch (Exception ignored) {}
                }
            }
        } catch (Exception ignored) {
            // Algunos proveedores no exponen el nombre del árbol.
        }

        String last = treeUri.getLastPathSegment();
        if (last == null || last.trim().isEmpty()) return fallback;
        int colon = last.lastIndexOf(':');
        if (colon >= 0 && colon < last.length() - 1) {
            String tail = last.substring(colon + 1).trim();
            if (!tail.isEmpty()) return tail;
        }
        return fallback;
    }

    private String resolveStickerExtension(String displayName, String mime) {
        String name = displayName == null ? "" : displayName.trim();
        int dot = name.lastIndexOf('.');
        if (dot >= 0 && dot < name.length() - 1) {
            String extension = name
                .substring(dot + 1)
                .toLowerCase(Locale.ROOT);
            if (isSupportedExtension(extension)) return extension;
        }

        String normalized = mime == null
            ? ""
            : mime.toLowerCase(Locale.ROOT).split(";")[0].trim();
        if ("image/webp".equals(normalized)) return "webp";
        if ("image/gif".equals(normalized)) return "gif";
        if ("image/png".equals(normalized)) return "png";
        return "";
    }

    private boolean isSupportedExtension(String extension) {
        return (
            "webp".equals(extension) ||
            "gif".equals(extension) ||
            "png".equals(extension)
        );
    }

    private String mimeForExtension(String extension) {
        if ("webp".equals(extension)) return "image/webp";
        if ("gif".equals(extension)) return "image/gif";
        if ("png".equals(extension)) return "image/png";
        return "application/octet-stream";
    }

    private int clampLimit(int raw) {
        if (raw <= 0) return DEFAULT_PAGE_SIZE;
        return Math.min(MAX_PAGE_SIZE, raw);
    }

    private SharedPreferences getPrefs(Context context) {
        return context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    private boolean hasPersistedReadPermission(
        ContentResolver resolver,
        Uri treeUri
    ) {
        try {
            for (UriPermission permission : resolver.getPersistedUriPermissions()) {
                if (
                    permission.getUri().equals(treeUri) &&
                    permission.isReadPermission()
                ) {
                    return true;
                }
            }
        } catch (Exception ignored) {
            // Si el sistema no puede listar permisos, se intenta leer igual.
            return true;
        }
        return false;
    }

    private void releaseTreePermission(ContentResolver resolver, Uri treeUri) {
        try {
            resolver.releasePersistableUriPermission(
                treeUri,
                Intent.FLAG_GRANT_READ_URI_PERMISSION
            );
        } catch (Exception ignored) {
            // El permiso ya no existía o el proveedor lo revocó.
        }
    }

    private JSObject unlinkedPayload(boolean needsPermission) {
        JSObject result = new JSObject();
        result.put("linked", false);
        result.put("needsPermission", needsPermission);
        result.put("name", "");
        result.put("offset", 0);
        result.put("total", 0);
        result.put("nextOffset", 0);
        result.put("hasMore", false);
        result.put("items", new JSArray());
        return result;
    }

    private void resolveOnUi(PluginCall call, JSObject result) {
        Activity activity = getActivity();
        if (activity != null) {
            activity.runOnUiThread(() -> call.resolve(result));
        } else {
            call.resolve(result);
        }
    }

    private void rejectOnUi(PluginCall call, String message) {
        rejectOnUi(call, message, null);
    }

    private void rejectOnUi(PluginCall call, String message, String code) {
        Activity activity = getActivity();
        Runnable task = () -> {
            if (code != null) call.reject(message, code);
            else call.reject(message);
        };
        if (activity != null) activity.runOnUiThread(task);
        else task.run();
    }

    @Override
    protected void handleOnDestroy() {
        executor.shutdownNow();
        pendingPickCall = null;
        super.handleOnDestroy();
    }

    private static final class FolderEntry {

        final String documentId;
        final String name;
        final String extension;
        final String mimeType;
        final long size;
        final long modified;

        FolderEntry(
            String documentId,
            String name,
            String extension,
            String mimeType,
            long size,
            long modified
        ) {
            this.documentId = documentId;
            this.name = name;
            this.extension = extension;
            this.mimeType = mimeType;
            this.size = size;
            this.modified = modified;
        }
    }
}
