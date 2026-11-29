package at.technikum.thesis.runner;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.exc.UnrecognizedPropertyException;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.lang.reflect.RecordComponent;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

class ApproachDescriptorTest {

    private static final Path WAY_A = Fixtures.ROOT.resolve("approaches/way-a/approach.json");
    private static final Path WAY_B = Fixtures.ROOT.resolve("approaches/way-b/approach.json");
    private static final Path WAY_C = Fixtures.ROOT.resolve("approaches/way-c/approach.json");
    private static final Path WAY_D = Fixtures.ROOT.resolve("approaches/way-d/approach.json");

    @Test
    void wayAPatchesBothKeysOfItsConfigMapInOneCall() throws Exception {
        ApproachDescriptor descriptor = ApproachDescriptor.read(WAY_A);

        assertEquals("way-a", descriptor.name());
        assertEquals(List.of("deploy/way-a-envvar"), descriptor.manifests());
        assertEquals(List.of("kubectl", "-n", "thesis", "patch", "configmap", "demo-config", "--type", "merge", "-p"),
                descriptor.commit().subList(0, 9));
        assertEquals(10, descriptor.commit().size());
        assertPatch(descriptor.commit().get(9), "configVersion", "{version}", "timeoutMs", "{timeoutMs}");
        assertEquals(descriptor.commit().subList(0, 9), descriptor.reset().subList(0, 9));
        assertPatch(descriptor.reset().get(9), "configVersion", "{initialVersion}", "timeoutMs", "{initialTimeoutMs}");
        assertNull(descriptor.trigger());
        assertNull(descriptor.sourceCheck());
        assertEquals(List.of(new ApproachDescriptor.Infrastructure("platform", "reloader-reloader")),
                descriptor.infrastructure());
        assertEquals(new ApproachDescriptor.Declared(List.of("Stakater Reloader"), 1, true,
                "none, values read at process start"), descriptor.declared());
    }

    @Test
    void wayBPatchesBothKeysOfItsConfigMapInOneCall() throws Exception {
        ApproachDescriptor descriptor = ApproachDescriptor.read(WAY_B);

        assertEquals("way-b", descriptor.name());
        assertEquals(List.of("deploy/way-b-volume"), descriptor.manifests());
        assertEquals(List.of("kubectl", "-n", "thesis", "patch", "configmap", "demo-config", "--type", "merge", "-p"),
                descriptor.commit().subList(0, 9));
        assertEquals(10, descriptor.commit().size());
        assertPatch(descriptor.commit().get(9), "demo.configVersion", "{version}", "demo.timeoutMs", "{timeoutMs}");
        assertEquals(descriptor.commit().subList(0, 9), descriptor.reset().subList(0, 9));
        assertPatch(descriptor.reset().get(9),
                "demo.configVersion", "{initialVersion}", "demo.timeoutMs", "{initialTimeoutMs}");
        assertNull(descriptor.trigger());
        assertNull(descriptor.sourceCheck());
        assertEquals(List.of(new ApproachDescriptor.Infrastructure("platform", "config-watcher")),
                descriptor.infrastructure());
        assertEquals(new ApproachDescriptor.Declared(List.of("Spring Cloud Kubernetes Configuration Watcher"), 1, true,
                "actuator refresh endpoint, refresh-scoped beans"), descriptor.declared());
    }

    @Test
    void wayCIsTheExampleOfThePlanWithASourceCheck() throws Exception {
        ApproachDescriptor descriptor = ApproachDescriptor.read(WAY_C);

        assertEquals("way-c", descriptor.name());
        assertEquals("Config Server and Bus refresh", descriptor.title());
        assertEquals(List.of("deploy/way-c-configserver"), descriptor.manifests());
        assertEquals(List.of("bash", "tools/way-c-commit.sh", "{initialVersion}", "{initialTimeoutMs}"),
                descriptor.reset());
        assertEquals(List.of("bash", "tools/way-c-commit.sh", "{version}", "{timeoutMs}"), descriptor.commit());
        assertEquals(List.of("kubectl", "-n", "platform", "exec", "deploy/config-server", "--",
                "curl", "-sf", "-X", "POST", "localhost:8888/actuator/busrefresh"), descriptor.trigger());
        assertEquals(List.of("bash", "-c",
                "git -C \"${CONFIG_REPO:-$HOME/config-repo}\" ls-remote -q origin HEAD"), descriptor.sourceCheck());
        assertEquals(List.of(new ApproachDescriptor.Infrastructure("platform", "config-server"),
                new ApproachDescriptor.Infrastructure("platform", "rabbitmq")), descriptor.infrastructure());
        assertEquals(new ApproachDescriptor.Declared(List.of("Config Server", "RabbitMQ"), 2, false,
                "config client and bus libraries, startup dependency"), descriptor.declared());
    }

    @Test
    void wayDDeliversThroughGitWithItsOwnResetScript() throws Exception {
        ApproachDescriptor descriptor = ApproachDescriptor.read(WAY_D);

        assertEquals("way-d", descriptor.name());
        assertEquals("GitOps with Argo CD and Helm", descriptor.title());
        assertEquals(List.of("deploy/way-d-gitops"), descriptor.manifests());
        assertEquals(List.of("bash", "tools/way-d-reset.sh", "{initialVersion}", "{initialTimeoutMs}"),
                descriptor.reset());
        assertEquals(List.of("bash", "tools/way-d-commit.sh", "{version}", "{timeoutMs}"), descriptor.commit());
        assertEquals(List.of("kubectl", "-n", "platform", "annotate", "application", "way-d",
                "argocd.argoproj.io/refresh=normal", "--overwrite"), descriptor.trigger());
        assertEquals(List.of("bash", "-c", "git -C \"${CONFIG_REPO_WAY_D:-$HOME/config-repo-way-d}\" "
                + "ls-remote -q --exit-code origin refs/heads/way-d"), descriptor.sourceCheck());
        assertEquals(List.of(new ApproachDescriptor.Infrastructure("platform", "argocd-redis"),
                new ApproachDescriptor.Infrastructure("platform", "argocd-repo-server"),
                new ApproachDescriptor.Infrastructure("platform", "argocd-application-controller")), descriptor.infrastructure());
        assertEquals(new ApproachDescriptor.Declared(List.of("Argo CD application controller",
                "Argo CD repo server", "Redis"), 2, true, "none, values read at process start"),
                descriptor.declared());
    }

    @Test
    void theManifestFoldersAndTheCommitScriptExist() throws Exception {
        for (Path file : List.of(WAY_A, WAY_B, WAY_C, WAY_D)) {
            for (String manifests : ApproachDescriptor.read(file).manifests()) {
                assertEquals(true, Files.isDirectory(Fixtures.ROOT.resolve(manifests)), manifests);
            }
        }
        assertEquals(true, Files.isRegularFile(Fixtures.ROOT.resolve(ApproachDescriptor.read(WAY_C).commit().get(1))));
        assertEquals(true, Files.isRegularFile(Fixtures.ROOT.resolve(ApproachDescriptor.read(WAY_D).commit().get(1))));
        assertEquals(true, Files.isRegularFile(Fixtures.ROOT.resolve(ApproachDescriptor.read(WAY_D).reset().get(1))));
    }

    @Test
    void only_way_c_has_a_ready_check_and_it_points_to_a_script_of_the_repository() throws Exception {
        List<String> check = ApproachDescriptor.read(WAY_C).readyCheck();

        assertEquals("bash", check.get(0));
        assertEquals(true, Files.isRegularFile(Fixtures.ROOT.resolve(check.get(1))));
        assertNull(ApproachDescriptor.read(WAY_A).readyCheck());
        assertNull(ApproachDescriptor.read(WAY_B).readyCheck());
        assertNull(ApproachDescriptor.read(WAY_D).readyCheck());
    }

    @Test
    void way_d_lists_redis_and_the_repo_server_before_the_application_controller() throws Exception {
        assertEquals(List.of("argocd-redis", "argocd-repo-server", "argocd-application-controller"),
                ApproachDescriptor.read(WAY_D).infrastructure().stream()
                        .map(ApproachDescriptor.Infrastructure::deployment).toList());
    }

    @Test
    void the_hardened_ways_a_and_b_are_their_default_with_only_their_own_tool() throws Exception {
        for (String[] pair : List.of(new String[]{"way-a", "reloader-hardened"},
                new String[]{"way-b", "config-watcher-hardened"})) {
            ApproachDescriptor base = descriptor(pair[0]);
            ApproachDescriptor hardened = descriptor(pair[0] + "-hardened");

            assertEquals(pair[0], hardened.variantOf());
            assertEquals(List.of(new ApproachDescriptor.Infrastructure("platform", pair[1])), hardened.infrastructure());
            assertEquals(List.of(base.manifests(), base.reset(), base.commit(), base.declared()),
                    List.of(hardened.manifests(), hardened.reset(), hardened.commit(), hardened.declared()));
            assertNull(hardened.trigger());
            assertNull(hardened.readyCheck());
        }
    }

    @Test
    void the_hardened_way_c_has_its_own_manifests_and_the_tools_trigger_and_ready_check_of_way_c() throws Exception {
        ApproachDescriptor base = descriptor("way-c");
        ApproachDescriptor hardened = descriptor("way-c-hardened");

        assertEquals("way-c", hardened.variantOf());
        assertEquals(List.of("deploy/way-c-hardened"), hardened.manifests());
        assertTrue(Files.isDirectory(Fixtures.ROOT.resolve("deploy/way-c-hardened")));
        assertEquals(List.of(base.infrastructure(), base.reset(), base.commit(), base.trigger(), base.sourceCheck(),
                        base.readyCheck()),
                List.of(hardened.infrastructure(), hardened.reset(), hardened.commit(), hardened.trigger(),
                        hardened.sourceCheck(), hardened.readyCheck()));
    }

    @Test
    void the_default_ways_are_no_variants() throws Exception {
        for (String name : List.of("way-a", "way-b", "way-c", "way-d")) {
            assertNull(descriptor(name).variantOf(), name);
        }
    }

    private static ApproachDescriptor descriptor(String name) throws Exception {
        return ApproachDescriptor.read(Fixtures.ROOT.resolve("approaches/" + name + "/approach.json"));
    }

    @Test
    void theSchemaHasNoPlaceForTimingRateReplicasOrValidity() {
        Set<String> fields = Arrays.stream(ApproachDescriptor.class.getRecordComponents())
                .map(RecordComponent::getName).collect(Collectors.toSet());

        assertEquals(Set.of("name", "title", "manifests", "reset", "commit", "trigger", "sourceCheck",
                "release", "infrastructure", "declared", "readyCheck", "variantOf"), fields);
    }

    @Test
    void rejectsADescriptorThatTriesToSetTheRate(@TempDir Path dir) throws Exception {
        assertThrows(UnrecognizedPropertyException.class, () -> ApproachDescriptor.read(with(dir, "ratePerSecond", 10)));
    }

    @Test
    void rejectsADescriptorThatTriesToSetADuration(@TempDir Path dir) throws Exception {
        assertThrows(UnrecognizedPropertyException.class, () -> ApproachDescriptor.read(with(dir, "durationSeconds", 30)));
        assertThrows(UnrecognizedPropertyException.class, () -> ApproachDescriptor.read(with(dir, "settleSeconds", 5)));
        assertThrows(UnrecognizedPropertyException.class, () -> ApproachDescriptor.read(with(dir, "replicas", 1)));
    }

    @Test
    void rejectsAnUnknownFieldInsideDeclaredAndInfrastructure(@TempDir Path dir) throws Exception {
        ObjectNode tree = (ObjectNode) Fixtures.JSON.readTree(WAY_C.toFile());
        ((ObjectNode) tree.get("declared")).put("observationSeconds", 10);
        Path declared = dir.resolve("declared.json");
        Files.writeString(declared, tree.toString());
        tree = (ObjectNode) Fixtures.JSON.readTree(WAY_C.toFile());
        ((ObjectNode) tree.get("infrastructure").get(0)).put("replicas", 2);
        Path infrastructure = dir.resolve("infrastructure.json");
        Files.writeString(infrastructure, tree.toString());

        assertThrows(UnrecognizedPropertyException.class, () -> ApproachDescriptor.read(declared));
        assertThrows(UnrecognizedPropertyException.class, () -> ApproachDescriptor.read(infrastructure));
    }

    @Test
    void onlyWayDHasARelease() throws Exception {
        assertEquals(List.of("kubectl", "-n", "platform", "delete", "application", "way-d", "--ignore-not-found",
                "--wait=true"), ApproachDescriptor.read(WAY_D).release());
        for (Path file : List.of(WAY_A, WAY_B, WAY_C)) {
            assertNull(ApproachDescriptor.read(file).release(), file.toString());
        }
    }

    @Test
    void aReleaseIsReadAsAnArgumentList() throws Exception {
        ApproachDescriptor descriptor = Fixtures.changed(WAY_D, ApproachDescriptor.class,
                tree -> tree.putArray("release").add("kubectl").add("delete").add("application").add("way-d"));

        assertEquals(List.of("kubectl", "delete", "application", "way-d"), descriptor.release());
        assertEquals(List.of(), descriptor.problems());
    }

    @Test
    void an_empty_ready_check_is_rejected() throws Exception {
        ApproachDescriptor descriptor = Fixtures.changed(WAY_C, ApproachDescriptor.class,
                tree -> tree.putArray("readyCheck"));

        assertEquals(List.of("readyCheck is empty"), descriptor.problems());
    }

    @Test
    void anEmptyReleaseIsRejected() throws Exception {
        ApproachDescriptor descriptor = Fixtures.changed(WAY_C, ApproachDescriptor.class,
                tree -> tree.putArray("release"));

        assertEquals(List.of("release is empty"), descriptor.problems());
    }

    @Test
    void reportsEveryMissingPart() {
        ApproachDescriptor descriptor = new ApproachDescriptor(null, null, null, null, null, null, null, null, null, null);

        assertEquals(List.of("name is missing", "manifests is empty", "reset is missing", "commit is missing",
                "infrastructure is empty", "declared is missing"), descriptor.problems());
    }

    @Test
    void commitAndResetMustCarryBothPlaceholders() throws Exception {
        ApproachDescriptor descriptor = Fixtures.changed(WAY_C, ApproachDescriptor.class, tree -> {
            tree.putArray("commit").add("bash").add("x.sh").add("{version}");
            tree.putArray("reset").add("bash").add("x.sh").add("v1").add("{initialTimeoutMs}");
        });

        assertEquals(List.of("reset must contain {initialVersion}", "commit must contain {timeoutMs}"),
                descriptor.problems());
    }

    @Test
    void infrastructureEntriesNeedNamespaceAndDeployment() throws Exception {
        ApproachDescriptor descriptor = Fixtures.changed(WAY_C, ApproachDescriptor.class,
                tree -> ((ObjectNode) tree.get("infrastructure").get(1)).remove("namespace"));

        assertEquals(List.of("every infrastructure entry needs namespace and deployment"), descriptor.problems());
    }

    @Test
    void readFailsOnAnInvalidDescriptor(@TempDir Path dir) throws Exception {
        ObjectNode tree = (ObjectNode) Fixtures.JSON.readTree(WAY_A.toFile());
        tree.remove("infrastructure");
        Path file = dir.resolve("approach.json");
        Files.writeString(file, tree.toString());

        assertThrows(IllegalArgumentException.class, () -> ApproachDescriptor.read(file));
    }

    private static Path with(Path dir, String field, int value) throws Exception {
        ObjectNode tree = (ObjectNode) Fixtures.JSON.readTree(WAY_A.toFile());
        tree.put(field, value);
        Path file = dir.resolve(field + ".json");
        Files.writeString(file, tree.toString());
        return file;
    }

    private static void assertPatch(String body, String versionKey, String version, String timeoutKey, String timeout)
            throws Exception {
        JsonNode data = Fixtures.JSON.readTree(body).path("data");

        assertEquals(2, data.size());
        assertEquals(version, data.path(versionKey).asText());
        assertEquals(timeout, data.path(timeoutKey).asText());
    }
}
