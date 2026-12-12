import java.lang.foreign.Arena;
import java.lang.foreign.FunctionDescriptor;
import java.lang.foreign.Linker;
import java.lang.foreign.MemorySegment;
import java.lang.foreign.SymbolLookup;
import java.lang.foreign.ValueLayout;
import java.lang.invoke.MethodHandle;
import java.nio.file.Path;

/**
 * Java 21+ Project Panama (Foreign Function & Memory API) example calling libmateone_ffi.
 */
public final class JavaFfmExample {

    public static void main(String[] args) throws Throwable {
        Path libPath = Path.of("rust/target/release", System.mapLibraryName("mateone_ffi"));
        Linker linker = Linker.nativeLinker();

        try (Arena arena = Arena.ofConfined()) {
            SymbolLookup lookup = SymbolLookup.libraryLookup(libPath, arena);

            MethodHandle versionFn = linker.downcallHandle(
                    lookup.find("mateone_version").orElseThrow(),
                    FunctionDescriptor.of(ValueLayout.ADDRESS)
            );
            MethodHandle fuzzyFn = linker.downcallHandle(
                    lookup.find("mateone_fuzzy_score_path").orElseThrow(),
                    FunctionDescriptor.of(ValueLayout.JAVA_INT, ValueLayout.ADDRESS, ValueLayout.ADDRESS)
            );
            MethodHandle freeFn = linker.downcallHandle(
                    lookup.find("mateone_free_string").orElseThrow(),
                    FunctionDescriptor.ofVoid(ValueLayout.ADDRESS)
            );

            MemorySegment rawVersion = (MemorySegment) versionFn.invokeExact();
            String version = rawVersion.reinterpret(128).getString(0);
            freeFn.invokeExact(rawVersion);

            int score = (int) fuzzyFn.invokeExact(
                    arena.allocateFrom("orca"),
                    arena.allocateFrom("OrcaTeamsView.tsx")
            );
            System.out.println("MateOne FFM version=" + version + ", fuzzyScore=" + score);
        }
    }
}
