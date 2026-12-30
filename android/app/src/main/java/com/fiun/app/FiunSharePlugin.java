package com.fiun.app;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import android.util.Log;
import android.webkit.MimeTypeMap;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.lang.ref.WeakReference;
import java.util.ArrayList;
import java.util.Locale;
import org.json.JSONArray;

/**
 * Recibe el contenido que otras apps comparten con Fiun desde el menú
 * "Compartir" de Android (enlaces, fotos y vídeos).
 *
 * MainActivity guarda aquí el Intent tanto al abrir la app en frío como en
 * onNewIntent cuando ya estaba abierta. JavaScript llama a getPendingShare()
 * para obtener el texto y los archivos; los adjuntos se copian a la caché
 * privada de la app para que el WebView pueda leerlos aunque el permiso
 * temporal del content:// original caduque.
 */
@CapacitorPlugin(name = "FiunShare")
public class FiunSharePlugin extends Plugin {

    private static final String TAG = "FiunShare";
    private static final String SHARE_CACHE_DIR = "fiun_share";
    private static final String CLIPBOARD_CACHE_DIR = "fiun_clipboard";

    private static volatile Intent pendingIntent;
    private static WeakReference<FiunSharePlugin> instanceRef = new WeakReference<>(
        null
    );

    @Override
    public void load() {
        instanceRef = new WeakReference<>(this);
    }

    /**
     * Llamado por MainActivity. Solo acepta intents ACTION_SEND y
     * ACTION_SEND_MULTIPLE; el resto (abrir la app, enlaces fiun://) se ignora.
     */
    public static void captureIntent(Intent intent) {
        if (intent == null) return;

        String action = intent.getAction();
        if (
            !Intent.ACTION_SEND.equals(action) &&
            !Intent.ACTION_SEND_MULTIPLE.equals(action)
        ) {
            return;
        }

        // Copia superficial para conservar extras y ClipData aunque la
        // actividad reutilice el Intent original.
        pendingIntent = new Intent(intent);

        FiunSharePlugin plugin = instanceRef.get();
        if (plugin != null) {
            plugin.notifyShareAvailable();
        }
    }

    private void notifyShareAvailable() {
        try {
            JSObject data = new JSObject();
            data.put("available", true);
            notifyListeners("shareReceived", data);
        } catch (Exception ignored) {
            // Si el WebView aún no está listo, getPendingShare() lo recogerá.
        }
    }

    /** Devuelve el contenido compartido pendiente y lo marca como consumido. */
    @PluginMethod
    public void getPendingShare(PluginCall call) {
        Intent intent;
        synchronized (FiunSharePlugin.class) {
            intent = pendingIntent;
            pendingIntent = null;
        }

        // El intent ya fue consumido por JavaScript. Lo quitamos también de la
        // actividad para que una recreación no vuelva a ofrecer el mismo
        // contenido compartido.
        clearConsumedActivityIntent();

        if (intent == null) {
            JSObject empty = new JSObject();
            empty.put("available", false);
            call.resolve(empty);
            return;
        }

        try {
            call.resolve(parseShareIntent(intent));
        } catch (Exception error) {
            call.reject("No se pudo leer el contenido compartido.", error);
        }
    }

    private void clearConsumedActivityIntent() {
        try {
            if (getActivity() == null) return;

            Intent current = getActivity().getIntent();
            if (current == null) return;

            String action = current.getAction();
            if (
                Intent.ACTION_SEND.equals(action) ||
                Intent.ACTION_SEND_MULTIPLE.equals(action)
            ) {
                getActivity().setIntent(new Intent(Intent.ACTION_MAIN));
            }
        } catch (Exception ignored) {
            // Si la actividad ya no existe no hay intent que limpiar.
        }
    }

    /**
     * Lee imágenes o stickers copiados en el portapapeles del sistema (por
     * ejemplo desde el teclado o desde WhatsApp) y devuelve archivos en la
     * caché privada listos para que la WebView los pegue como sticker.
     */
    @PluginMethod
    public void readClipboardFiles(PluginCall call) {
        JSONArray files = new JSONArray();

        try {
            Context context = getContext();
            ClipboardManager clipboard = (ClipboardManager) context.getSystemService(
                Context.CLIPBOARD_SERVICE
            );

            if (clipboard != null && clipboard.hasPrimaryClip()) {
                ClipData clip = clipboard.getPrimaryClip();

                if (clip != null) {
                    File root = new File(context.getCacheDir(), CLIPBOARD_CACHE_DIR);
                    deleteRecursively(root);
                    File clipDir = new File(
                        root,
                        "clip_" + System.currentTimeMillis()
                    );

                    for (int index = 0; index < clip.getItemCount(); index++) {
                        ClipData.Item item = clip.getItemAt(index);
                        if (item == null) continue;

                        Uri uri = item.getUri();
                        if (uri == null && item.getIntent() != null) {
                            uri = item.getIntent().getData();
                        }
                        if (uri == null) continue;

                        try {
                            JSObject file = copyUriToCache(
                                context,
                                uri,
                                clipDir,
                                index,
                                ""
                            );
                            if (file != null) files.put(file);
                        } catch (Exception error) {
                            Log.w(
                                TAG,
                                "No se pudo leer un archivo del portapapeles",
                                error
                            );
                        }
                    }
                }
            }
        } catch (Exception error) {
            Log.w(TAG, "No se pudo acceder al portapapeles", error);
        }

        JSObject payload = new JSObject();
        payload.put("available", files.length() > 0);
        payload.put("files", files);
        call.resolve(payload);
    }

    /**
     * Comparte una imagen de la caché privada usando una URI FileProvider
     * válida y grant de lectura temporal. El texto viaja como EXTRA_TEXT para
     * que las apps externas lo usen como pie de foto de la imagen.
     */
    @PluginMethod
    public void shareImage(PluginCall call) {
        String path = call.getString("path", "");
        String uriText = call.getString("uri", "");
        String text = call.getString("text", "");
        String title = call.getString("title", "");
        String dialogTitle = call.getString("dialogTitle", "Compartir");
        String mimeType = normalizeMime(call.getString("mimeType", "image/png"));

        try {
            Context context = getContext();
            File cacheRoot = context.getCacheDir().getCanonicalFile();
            File file = resolveShareImageFile(context, cacheRoot, path, uriText);

            if (file == null || !file.exists() || file.length() <= 0) {
                call.reject("No se encontró la imagen para compartir.");
                return;
            }

            Uri contentUri = FileProvider.getUriForFile(
                context,
                context.getPackageName() + ".fileprovider",
                file
            );

            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType(mimeType.isEmpty() ? "image/png" : mimeType);
            send.putExtra(Intent.EXTRA_STREAM, contentUri);
            if (text != null && !text.trim().isEmpty()) {
                send.putExtra(Intent.EXTRA_TEXT, text);
            }
            if (title != null && !title.trim().isEmpty()) {
                send.putExtra(Intent.EXTRA_SUBJECT, title);
            }
            send.setClipData(ClipData.newRawUri("", contentUri));
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

            Intent chooser = Intent.createChooser(send, dialogTitle);
            chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getActivity().startActivity(chooser);

            JSObject result = new JSObject();
            result.put("shared", true);
            call.resolve(result);
        } catch (Exception error) {
            Log.w(TAG, "No se pudo compartir la imagen", error);
            call.reject(
                error.getMessage() != null
                    ? error.getMessage()
                    : "No se pudo compartir la imagen."
            );
        }
    }

    private File resolveShareImageFile(
        Context context,
        File cacheRoot,
        String path,
        String uriText
    ) throws Exception {
        String cleanPath = path == null ? "" : path.trim();

        if (!cleanPath.isEmpty()) {
            File candidate;
            if (cleanPath.startsWith("file:")) {
                Uri parsed = Uri.parse(cleanPath);
                candidate = parsed.getPath() == null
                    ? null
                    : new File(parsed.getPath());
            } else if (cleanPath.startsWith("content:")) {
                candidate = null;
            } else if (new File(cleanPath).isAbsolute()) {
                candidate = new File(cleanPath);
            } else {
                candidate = new File(context.getCacheDir(), cleanPath);
            }

            File resolved = withinCache(candidate, cacheRoot);
            if (resolved != null) return resolved;
        }

        String cleanUri = uriText == null ? "" : uriText.trim();
        if (cleanUri.startsWith("file:")) {
            Uri parsed = Uri.parse(cleanUri);
            if (parsed.getPath() != null) {
                return withinCache(new File(parsed.getPath()), cacheRoot);
            }
        }

        return null;
    }

    private File withinCache(File candidate, File cacheRoot) throws Exception {
        if (candidate == null) return null;
        File canonical = candidate.getCanonicalFile();
        String prefix = cacheRoot.getPath() + File.separator;
        if (!canonical.getPath().startsWith(prefix)) return null;
        return canonical;
    }

    private JSObject parseShareIntent(Intent intent) throws Exception {
        Context context = getContext();
        String action = intent.getAction();
        String sharedType = normalizeMime(intent.getType());

        String title = charSequenceToString(
            intent.getCharSequenceExtra(Intent.EXTRA_TITLE)
        );
        String subject = charSequenceToString(
            intent.getCharSequenceExtra(Intent.EXTRA_SUBJECT)
        );
        String text = charSequenceToString(
            intent.getCharSequenceExtra(Intent.EXTRA_TEXT)
        );

        ArrayList<Uri> uris = extractStreamUris(intent);
        JSONArray files = new JSONArray();

        File root = new File(context.getCacheDir(), SHARE_CACHE_DIR);
        deleteRecursively(root);

        long now = System.currentTimeMillis();
        File shareDir = new File(root, "share_" + now);

        Log.d(
            TAG,
            "parseShare action=" +
            action +
            " type=" +
            sharedType +
            " uris=" +
            uris.size()
        );

        for (int index = 0; index < uris.size(); index++) {
            try {
                JSObject file = copyUriToCache(
                    context,
                    uris.get(index),
                    shareDir,
                    index,
                    sharedType
                );
                if (file != null) files.put(file);
            } catch (Exception error) {
                // Un archivo inaccesible no debe impedir compartir el resto.
                Log.w(TAG, "No se pudo copiar el archivo compartido", error);
            }
        }

        JSObject payload = new JSObject();
        boolean available =
            !text.isEmpty() ||
            !subject.isEmpty() ||
            !title.isEmpty() ||
            files.length() > 0;

        payload.put("available", available);
        payload.put("id", "share_" + now);
        payload.put("action", action == null ? Intent.ACTION_SEND : action);
        payload.put("title", title);
        payload.put("subject", subject);
        payload.put("text", text);
        payload.put(
            "mimeType",
            sharedType.isEmpty() ? "*/*" : sharedType
        );
        payload.put("files", files);

        return payload;
    }

    @SuppressWarnings("deprecation")
    private ArrayList<Uri> extractStreamUris(Intent intent) {
        ArrayList<Uri> uris = new ArrayList<>();

        try {
            if (Intent.ACTION_SEND_MULTIPLE.equals(intent.getAction())) {
                ArrayList<Uri> list = intent.getParcelableArrayListExtra(
                    Intent.EXTRA_STREAM
                );
                if (list != null) {
                    for (Uri uri : list) {
                        if (uri != null && !uris.contains(uri)) uris.add(uri);
                    }
                }
            } else {
                Uri single = intent.getParcelableExtra(Intent.EXTRA_STREAM);
                if (single != null) uris.add(single);
            }
        } catch (Exception ignored) {
            // Algunos proveedores entregan EXTRA_STREAM con otro tipo.
        }

        ClipData clip = intent.getClipData();
        if (clip != null) {
            for (int i = 0; i < clip.getItemCount(); i++) {
                Uri uri = clip.getItemAt(i).getUri();
                if (uri != null && !uris.contains(uri)) uris.add(uri);
            }
        }

        // Algunos lanzadores colocan el archivo en el data URI del Intent.
        if (uris.isEmpty()) {
            Uri data = intent.getData();
            if (data != null) uris.add(data);
        }

        return uris;
    }

    private JSObject copyUriToCache(
        Context context,
        Uri uri,
        File shareDir,
        int index,
        String sharedType
    ) throws Exception {
        ContentResolver resolver = context.getContentResolver();
        String displayName = queryDisplayName(resolver, uri);
        String detectedType = null;

        try {
            detectedType = resolver.getType(uri);
        } catch (Exception ignored) {
            // Se deduce por la extensión o por el tipo del Intent.
        }

        String mimeType = resolveMime(detectedType, displayName, sharedType);
        String extension = extensionForMime(mimeType, displayName);
        String fileName = buildFileName(
            displayName,
            "fiun_" + (index + 1),
            extension
        );

        if (!shareDir.exists() && !shareDir.mkdirs()) {
            throw new Exception("No se pudo preparar la carpeta temporal.");
        }

        File destination = new File(shareDir, uniqueFileName(shareDir, fileName));
        InputStream input = resolver.openInputStream(uri);
        if (input == null) {
            throw new Exception("No se pudo abrir el archivo compartido.");
        }

        long copied = 0;

        try (
            InputStream source = input;
            OutputStream output = new FileOutputStream(destination)
        ) {
            byte[] buffer = new byte[64 * 1024];
            int read;

            while ((read = source.read(buffer)) != -1) {
                output.write(buffer, 0, read);
                copied += read;
            }

            output.flush();
        }

        JSObject file = new JSObject();
        file.put("name", fileName);
        file.put("mimeType", mimeType);
        file.put("size", copied);
        file.put("uri", Uri.fromFile(destination).toString());
        file.put("path", destination.getAbsolutePath());

        return file;
    }

    private String queryDisplayName(ContentResolver resolver, Uri uri) {
        if ("file".equals(uri.getScheme())) {
            return uri.getLastPathSegment();
        }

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
                        return value;
                    }
                }
            }
        } catch (Exception ignored) {
            // El proveedor no permite consultar metadatos.
        } finally {
            if (cursor != null) {
                try {
                    cursor.close();
                } catch (Exception ignored) {
                    // Nada que cerrar.
                }
            }
        }

        return uri.getLastPathSegment();
    }

    private String normalizeMime(String mime) {
        if (mime == null) return "";
        String value = mime.trim().toLowerCase(Locale.ROOT).split(";")[0].trim();
        return value;
    }

    private String resolveMime(
        String detected,
        String fileName,
        String sharedType
    ) {
        String candidate = normalizeMime(detected);
        String byExtension = mimeFromExtension(extensionOf(fileName));

        if (
            candidate.isEmpty() ||
            "*/*".equals(candidate) ||
            "application/octet-stream".equals(candidate)
        ) {
            if (!byExtension.isEmpty()) candidate = byExtension;
        }

        if (candidate.isEmpty() || "*/*".equals(candidate)) {
            if (
                sharedType.startsWith("image/") && !"image/*".equals(sharedType)
            ) {
                candidate = sharedType;
            } else if (
                sharedType.startsWith("video/") && !"video/*".equals(sharedType)
            ) {
                candidate = sharedType;
            } else if ("image/*".equals(sharedType)) {
                candidate = "image/jpeg";
            } else if ("video/*".equals(sharedType)) {
                candidate = "video/mp4";
            } else if (!sharedType.isEmpty()) {
                candidate = sharedType;
            }
        }

        if (candidate.isEmpty()) candidate = "application/octet-stream";

        return candidate;
    }

    private String extensionOf(String fileName) {
        if (fileName == null) return "";
        String name = fileName.trim();
        int dot = name.lastIndexOf('.');
        if (dot < 0 || dot == name.length() - 1) return "";
        return name.substring(dot + 1).toLowerCase(Locale.ROOT);
    }

    private String mimeFromExtension(String extension) {
        if (extension == null || extension.isEmpty()) return "";
        String mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(
            extension
        );
        return normalizeMime(mime);
    }

    private String extensionForMime(String mime, String fileName) {
        String byName = extensionOf(fileName);
        if (!byName.isEmpty() && byName.length() <= 8) return byName;

        String lower = normalizeMime(mime);
        if (lower.startsWith("image/")) {
            String subtype = lower.substring("image/".length());
            if ("jpeg".equals(subtype) || "jpg".equals(subtype)) return "jpg";
            if ("png".equals(subtype)) return "png";
            if ("webp".equals(subtype)) return "webp";
            if ("gif".equals(subtype)) return "gif";
            if ("heic".equals(subtype)) return "heic";
            if ("heif".equals(subtype)) return "heif";
        }
        if (lower.startsWith("video/")) {
            String subtype = lower.substring("video/".length());
            if ("quicktime".equals(subtype)) return "mov";
            if ("3gpp".equals(subtype)) return "3gp";
            if ("x-matroska".equals(subtype)) return "mkv";
            if ("mpeg".equals(subtype)) return "mpg";
            if ("mp4".equals(subtype)) return "mp4";
            if ("webm".equals(subtype)) return "webm";
            if ("ogg".equals(subtype)) return "ogv";
        }

        String fromMap = MimeTypeMap.getSingleton().getExtensionFromMimeType(
            lower
        );
        return fromMap == null ? "" : fromMap;
    }

    private String buildFileName(String raw, String fallback, String extension) {
        String name = raw == null ? "" : raw.trim();
        int slash = Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\'));
        if (slash >= 0) name = name.substring(slash + 1);

        name = name.replaceAll("[^A-Za-z0-9._()\\- ]", "_").trim();

        while (name.startsWith(".")) name = name.substring(1);

        if (name.isEmpty()) name = fallback;

        if (
            !name.contains(".") &&
            extension != null &&
            !extension.isEmpty()
        ) {
            name = name + "." + extension;
        }

        if (name.length() > 120) {
            int dot = name.lastIndexOf('.');
            String tail = dot > 0 ? name.substring(dot) : "";
            name = name.substring(0, 120 - tail.length()) + tail;
        }

        return name;
    }

    private String uniqueFileName(File directory, String fileName) {
        if (!new File(directory, fileName).exists()) return fileName;

        int dot = fileName.lastIndexOf('.');
        String base = dot > 0 ? fileName.substring(0, dot) : fileName;
        String tail = dot > 0 ? fileName.substring(dot) : "";

        for (int suffix = 2; suffix < 1000; suffix++) {
            String candidate = base + "_" + suffix + tail;
            if (!new File(directory, candidate).exists()) return candidate;
        }

        return base + "_" + System.currentTimeMillis() + tail;
    }

    private String charSequenceToString(CharSequence value) {
        return value == null ? "" : value.toString().trim();
    }

    private void deleteRecursively(File file) {
        if (file == null || !file.exists()) return;

        File[] children = file.listFiles();
        if (children != null) {
            for (File child : children) deleteRecursively(child);
        }

        file.delete();
    }
}
