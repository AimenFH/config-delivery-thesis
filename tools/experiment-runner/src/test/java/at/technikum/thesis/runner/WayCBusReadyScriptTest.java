package at.technikum.thesis.runner;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.PosixFilePermissions;
import java.util.List;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.assertEquals;

class WayCBusReadyScriptTest {

    private static final Path SCRIPT = Fixtures.ROOT.resolve("tools/way-c-bus-ready.sh");

    @TempDir
    Path bin;

    @Test
    void passes_when_every_ready_probe_pod_and_the_config_server_have_a_bus_queue_with_a_consumer() throws Exception {
        assertEquals(0, run(List.of("True", "True", "True"),
                List.of("springCloudBus.anonymous.a\t1", "springCloudBus.anonymous.b\t1",
                        "springCloudBus.anonymous.c\t1", "springCloudBus.anonymous.d\t1")));
    }

    @Test
    void fails_while_a_ready_probe_pod_has_no_bus_queue_yet() throws Exception {
        assertEquals(1, run(List.of("True", "True", "True"),
                List.of("springCloudBus.anonymous.a\t1", "springCloudBus.anonymous.b\t1",
                        "springCloudBus.anonymous.c\t1")));
    }

    @Test
    void a_bus_queue_without_a_consumer_does_not_count() throws Exception {
        assertEquals(1, run(List.of("True", "True"),
                List.of("springCloudBus.anonymous.a\t1", "springCloudBus.anonymous.b\t1",
                        "springCloudBus.anonymous.c\t0")));
    }

    @Test
    void a_probe_pod_that_is_not_ready_needs_no_bus_queue() throws Exception {
        assertEquals(0, run(List.of("True", "True", "False"),
                List.of("springCloudBus.anonymous.a\t1", "springCloudBus.anonymous.b\t1",
                        "springCloudBus.anonymous.c\t1")));
    }

    @Test
    void queues_of_other_exchanges_do_not_count() throws Exception {
        assertEquals(1, run(List.of("True"),
                List.of("springCloudBus.anonymous.a\t1", "other.queue\t1")));
    }

    @Test
    void fails_when_rabbitmq_cannot_be_reached() throws Exception {
        Files.writeString(bin.resolve("queues"), "");
        assertEquals(1, runWithFake(List.of("True"), "exit 69"));
    }

    private int run(List<String> ready, List<String> queues) throws Exception {
        Files.writeString(bin.resolve("queues"), String.join("\n", queues) + "\n");
        return runWithFake(ready, "cat \"$(dirname \"$0\")/queues\"");
    }

    private int runWithFake(List<String> ready, String queuesCommand) throws Exception {
        Files.writeString(bin.resolve("ready"), String.join("\n", ready) + "\n");
        Path kubectl = bin.resolve("kubectl");
        Files.writeString(kubectl, """
                #!/usr/bin/env bash
                case "$*" in
                  *list_queues*) %s ;;
                  *"get pods"*) cat "$(dirname "$0")/ready" ;;
                  *) echo "unexpected: $*" >&2; exit 2 ;;
                esac
                """.formatted(queuesCommand));
        Files.setPosixFilePermissions(kubectl, PosixFilePermissions.fromString("rwxr-xr-x"));
        ProcessBuilder builder = new ProcessBuilder("bash", SCRIPT.toString()).redirectErrorStream(true);
        builder.environment().put("PATH", bin + ":" + System.getenv("PATH"));
        Process process = builder.start();
        process.getInputStream().readAllBytes();
        if (!process.waitFor(20, TimeUnit.SECONDS)) {
            process.destroyForcibly();
            throw new AssertionError("the script did not finish");
        }
        return process.exitValue();
    }
}
