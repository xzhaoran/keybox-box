package android.graphics;

/** Compile-time-only stub. The real framework class is used on device. */
public class Bitmap {
    public enum Config { ARGB_8888 }
    public enum CompressFormat { PNG, WEBP_LOSSY }

    public static Bitmap createBitmap(int width, int height, Config config) { return null; }
    public boolean compress(CompressFormat format, int quality, java.io.OutputStream stream) { return false; }
    public void recycle() {}
}
