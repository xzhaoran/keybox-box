package keybox.apps;

import android.content.Context;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.drawable.Drawable;

import java.io.ByteArrayOutputStream;
import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;

/**
 * Keybox Box - app catalog helper.
 *
 * Runs as root through app_process. Lists installed packages with their
 * launcher-style label and icon (rendered to a small WebP and base64 encoded)
 * so the WebUI can show a searchable, icon-bearing app picker without any
 * network access.
 *
 * Output (UTF-8, one record per line, tab separated):
 *   app <TAB> packageName <TAB> label <TAB> base64-webp <TAB> system(1|0)
 * "system" is 1 when ApplicationInfo.FLAG_SYSTEM is set. The WebUI keeps
 * those entries for naming packages already in scoop, but hides them from
 * the add-app picker.
 * A failure is reported as a single "KBX_APPS_ERROR: ..." line on stderr with
 * exit code 2.
 */
public final class AppList {
    private static final int ICON_SIZE = 96;
    private static final int FLAG_SYSTEM = 1 << 0;

    private AppList() {}

    public static void main(String[] args) {
        try {
            Context context = systemContext();
            PackageManager pm = context.getPackageManager();
            List<ApplicationInfo> apps = pm.getInstalledApplications(0);
            if (apps == null) apps = Collections.emptyList();

            ArrayList<Row> rows = new ArrayList<Row>(apps.size());
            for (int i = 0; i < apps.size(); i++) {
                ApplicationInfo ai = apps.get(i);
                if (ai == null || ai.packageName == null || ai.packageName.length() == 0) continue;
                CharSequence label = null;
                try { label = pm.getApplicationLabel(ai); } catch (Throwable ignored) {}
                String safeLabel = sanitize(label == null ? "" : label.toString());
                if (safeLabel.length() == 0) safeLabel = ai.packageName;
                String icon = "";
                try { icon = renderIcon(pm, ai); } catch (Throwable ignored) {}
                boolean system = (ai.flags & FLAG_SYSTEM) != 0;
                rows.add(new Row(ai.packageName, safeLabel, icon, system));
            }
            Collections.sort(rows, new Comparator<Row>() {
                public int compare(Row a, Row b) {
                    int c = a.label.toLowerCase(java.util.Locale.ROOT).compareTo(b.label.toLowerCase(java.util.Locale.ROOT));
                    return c != 0 ? c : a.pkg.compareTo(b.pkg);
                }
            });
            StringBuilder out = new StringBuilder(rows.size() * 2048);
            for (int i = 0; i < rows.size(); i++) {
                Row r = rows.get(i);
                out.append("app\t").append(r.pkg).append('\t').append(r.label).append('\t').append(r.icon)
                    .append('\t').append(r.system ? '1' : '0').append('\n');
            }
            System.out.print(out.toString());
            System.out.flush();
        } catch (Throwable error) {
            Throwable cause = error;
            if (error instanceof java.lang.reflect.InvocationTargetException && error.getCause() != null) {
                cause = error.getCause();
            }
            System.err.println("KBX_APPS_ERROR: " + cause.getClass().getName() + ": " + cause.getMessage());
            System.exit(2);
        }
    }

    private static Context systemContext() throws Exception {
        // ActivityThread is a hidden framework class; only its two lookup
        // names are referenced reflectively so this helper does not need a
        // full android.jar at compile time. Everything after the Context is
        // public PackageManager API, stable across Android releases.
        // systemMain() installs framework handlers on the calling thread.
        Class<?> looper = Class.forName("android.os.Looper");
        looper.getMethod("prepareMainLooper").invoke(null);
        Class<?> activityThread = Class.forName("android.app.ActivityThread");
        Method systemMain = activityThread.getMethod("systemMain");
        Object thread = systemMain.invoke(null);
        Method getSystemContext = activityThread.getMethod("getSystemContext");
        return (Context) getSystemContext.invoke(thread);
    }

    private static String renderIcon(PackageManager pm, ApplicationInfo ai) {
        Drawable drawable = pm.getApplicationIcon(ai);
        if (drawable == null) return "";
        Bitmap bitmap = Bitmap.createBitmap(ICON_SIZE, ICON_SIZE, Bitmap.Config.ARGB_8888);
        if (bitmap == null) return "";
        try {
            Canvas canvas = new Canvas(bitmap);
            drawable.setBounds(0, 0, ICON_SIZE, ICON_SIZE);
            drawable.draw(canvas);
            ByteArrayOutputStream stream = new ByteArrayOutputStream(4096);
            if (!bitmap.compress(Bitmap.CompressFormat.WEBP_LOSSY, 82, stream)) return "";
            return Base64.getEncoder().encodeToString(stream.toByteArray());
        } finally {
            bitmap.recycle();
        }
    }

    private static String sanitize(String value) {
        StringBuilder out = new StringBuilder(value.length());
        for (int i = 0; i < value.length(); i++) {
            char c = value.charAt(i);
            if (c == '\t' || c == '\n' || c == '\r' || c < 0x20) out.append(' ');
            else out.append(c);
        }
        String text = out.toString();
        return text.length() > 160 ? text.substring(0, 160) : text;
    }

    private static final class Row {
        final String pkg;
        final String label;
        final String icon;
        final boolean system;

        Row(String pkg, String label, String icon, boolean system) {
            this.pkg = pkg;
            this.label = label;
            this.icon = icon;
            this.system = system;
        }
    }
}
