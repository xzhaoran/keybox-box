package android.content.pm;

/** Compile-time-only stub. The real framework class is used on device. */
public abstract class PackageManager {
    public abstract java.util.List<ApplicationInfo> getInstalledApplications(int flags);
    public abstract CharSequence getApplicationLabel(ApplicationInfo info);
    public abstract android.graphics.drawable.Drawable getApplicationIcon(ApplicationInfo info);
    public abstract android.graphics.drawable.Drawable getDefaultActivityIcon();
}
