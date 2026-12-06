package at.technikum.thesis.runner;

import com.fasterxml.jackson.databind.node.ObjectNode;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.net.URI;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class ProtocolTest {

    @Test
    void protocolVersionOneHoldsTheConstantsOfThePlan() throws Exception {
        Protocol protocol = Fixtures.protocol();

        assertEquals(1, protocol.protocolVersion());
        assertEquals("thesis", protocol.namespace());
        assertEquals("probe-service", protocol.deployment());
        assertEquals("probe-service", protocol.service());
        assertEquals(URI.create("http://localhost:30080/probe"), protocol.uri());
        assertEquals(3, protocol.replicas());
        assertEquals(50, protocol.ratePerSecond());
        assertEquals(2000, protocol.requestTimeoutMillis());
        assertEquals("v1", protocol.initialVersion());
        assertEquals("1000", protocol.initialTimeoutMs());
        assertEquals("v2", protocol.targetVersion());
        assertEquals("v0", protocol.unconfiguredVersion());
        assertEquals(100, protocol.settleSeconds());
        assertEquals(30, protocol.warmupSeconds());
        assertEquals(60, protocol.baselineSeconds());
        assertEquals(150, protocol.observationSeconds());
        assertEquals(5, protocol.resourceSamplingSeconds());
        assertEquals(1000, protocol.coverageLimitMillis());
        assertEquals(25, protocol.maxBlocks());
        assertEquals(2, protocol.retriesPerBlock());
    }

    @Test
    void steadyStateInstrumentLimitsAndStatisticsFollowThePlan() throws Exception {
        Protocol protocol = Fixtures.protocol();

        assertEquals(60, protocol.steadyProbes());
        assertEquals(200, protocol.steadyMaxLatencyMillis());
        assertEquals(10, protocol.steadySnapshotGapSeconds());
        assertEquals(120, protocol.steadyTimeoutSeconds());
        assertEquals(15, protocol.triggerTimeoutSeconds());
        assertEquals(100, protocol.scheduleLagLimitMillis());
        assertEquals(0.01, protocol.unsentLimitRatio());
        assertEquals(15, protocol.resourceGapLimitSeconds());
        assertEquals(10000, protocol.bootstrapResamples());
        assertEquals(20261115L, protocol.bootstrapSeed());
        assertEquals(List.of("approaches/way-a/approach.json", "approaches/way-b/approach.json",
                "approaches/way-c/approach.json", "approaches/way-d/approach.json"), protocol.approaches());
    }

    @Test
    void workloadHoldsTheFixedFieldsOfEveryApproach() throws Exception {
        Protocol.Workload workload = Fixtures.protocol().workload();

        assertEquals(new Protocol.Workload("probe-service:0.3.0", "probe", "250m", "384Mi", "500m", "512Mi",
                "/actuator/health/readiness", 8080, 2, "kubernetes.io/hostname", 1, "DoNotSchedule",
                "NodePort", 80, 8080, 30080, Map.of("app", "probe-service")), workload);
    }

    @Test
    void database_names_the_pod_and_the_table_that_is_emptied_before_every_run() throws Exception {
        Protocol.Database database = Fixtures.protocol().database();

        assertEquals(new Protocol.Database("data", "postgres-0", "postgres", "thesis", "probe", "probe_request"),
                database);
    }

    @Test
    void rejects_a_missing_database_and_an_empty_table_name() throws Exception {
        Protocol noDatabase = Fixtures.protocolWith(tree -> tree.remove("database"));
        Protocol noTable = Fixtures.protocolWith(tree -> ((ObjectNode) tree.get("database")).put("table", " "));

        assertEquals(List.of("database is missing"), noDatabase.problems());
        assertEquals(List.of("database.table is missing"), noTable.problems());
    }

    @Test
    void theFileHasNoProblems() throws Exception {
        assertEquals(List.of(), Fixtures.protocol().problems());
    }

    @Test
    void protocol_version_two_differs_from_version_one_only_in_the_version_number() throws Exception {
        Protocol versionTwo = Fixtures.protocolV2();

        assertEquals(2, versionTwo.protocolVersion());
        assertEquals(List.of(), versionTwo.problems());
        assertEquals(Fixtures.protocolWith(tree -> tree.put("protocolVersion", 2)), versionTwo);
    }

    @Test
    void protocol_version_two_names_image_0_3_0_and_the_database() throws Exception {
        Protocol versionTwo = Fixtures.protocolV2();

        assertEquals("probe-service:0.3.0", versionTwo.workload().image());
        assertEquals(new Protocol.Database("data", "postgres-0", "postgres", "thesis", "probe", "probe_request"),
                versionTwo.database());
    }

    @Test
    void protocol_version_three_differs_from_version_two_only_in_the_version_number_and_the_run_scope()
            throws Exception {
        Protocol versionThree = Fixtures.protocolV3();

        assertEquals(3, versionThree.protocolVersion());
        assertEquals(List.of(), versionThree.problems());
        assertTrue(versionThree.runScopedInfrastructure());
        assertEquals(Fixtures.protocolWith(tree -> tree.put("protocolVersion", 3)
                .put("infrastructureScope", "run")), versionThree);
    }

    @Test
    void protocol_version_four_differs_from_version_three_only_in_the_version_the_observation_after_infra_up_the_repeat_of_failed_triggers_and_the_hardened_variants()
            throws Exception {
        Protocol versionFour = Fixtures.protocolV4();

        assertEquals(List.of(), versionFour.problems());
        assertEquals(Fixtures.protocolWith(tree -> {
            tree.put("protocolVersion", 4).put("infrastructureScope", "run").put("observationSecondsAfterInfraUp", 600);
            tree.putObject("repeatFailedTriggers").put("intervalSeconds", 5).put("deadlineSeconds", 60);
            tree.withArray("approaches").add("approaches/way-a-hardened/approach.json")
                    .add("approaches/way-b-hardened/approach.json").add("approaches/way-c-hardened/approach.json");
        }), versionFour);
    }

    @Test
    void versions_one_to_three_have_no_observation_after_infra_up_and_no_repeat_of_failed_triggers() throws Exception {
        for (Protocol protocol : List.of(Fixtures.protocol(), Fixtures.protocolV2(), Fixtures.protocolV3())) {
            assertNull(protocol.observationSecondsAfterInfraUp());
            assertNull(protocol.repeatFailedTriggers());
        }
    }

    @Test
    void rejects_an_observation_after_infra_up_that_is_not_positive() throws Exception {
        Protocol protocol = Fixtures.protocolWith(tree -> tree.put("observationSecondsAfterInfraUp", 0));

        assertEquals(List.of("observationSecondsAfterInfraUp must be positive"), protocol.problems());
    }

    @Test
    void rejects_a_repeat_of_failed_triggers_with_an_interval_of_zero() throws Exception {
        Protocol protocol = Fixtures.protocolWith(tree -> tree.putObject("repeatFailedTriggers")
                .put("intervalSeconds", 0).put("deadlineSeconds", 60));

        assertEquals(List.of("repeatFailedTriggers.intervalSeconds must be positive"), protocol.problems());
    }

    @Test
    void rejects_a_repeat_of_failed_triggers_whose_deadline_is_shorter_than_its_interval() throws Exception {
        Protocol protocol = Fixtures.protocolWith(tree -> tree.putObject("repeatFailedTriggers")
                .put("intervalSeconds", 5).put("deadlineSeconds", 4));

        assertEquals(List.of("repeatFailedTriggers.deadlineSeconds must not be shorter than intervalSeconds"),
                protocol.problems());
    }

    @Test
    void versions_one_and_two_keep_the_infrastructure_of_every_approach_up() throws Exception {
        assertEquals(null, Fixtures.protocol().infrastructureScope());
        assertFalse(Fixtures.protocol().runScopedInfrastructure());
        assertFalse(Fixtures.protocolV2().runScopedInfrastructure());
        assertFalse(Fixtures.protocolWith(tree -> tree.put("infrastructureScope", "all")).runScopedInfrastructure());
    }

    @Test
    void rejects_an_infrastructure_scope_other_than_all_or_run() throws Exception {
        Protocol protocol = Fixtures.protocolWith(tree -> tree.put("infrastructureScope", "block"));

        assertEquals(List.of("infrastructureScope must be all or run"), protocol.problems());
    }

    @Test
    void read_fails_when_the_file_name_and_protocolVersion_disagree(@TempDir Path dir) throws Exception {
        Path file = dir.resolve("protocol-v3.json");
        ObjectNode tree = (ObjectNode) Fixtures.JSON.readTree(Fixtures.PROTOCOL_V2.toFile());
        Files.writeString(file, tree.toString());

        IllegalArgumentException failure = assertThrows(IllegalArgumentException.class, () -> Protocol.read(file));
        assertTrue(failure.getMessage().contains("the file name says version 3, protocolVersion is 2"),
                failure.getMessage());
    }

    @Test
    void read_accepts_a_file_name_without_a_version(@TempDir Path dir) throws Exception {
        Path file = dir.resolve("protocol.json");
        Files.writeString(file, Fixtures.JSON.readTree(Fixtures.PROTOCOL_V2.toFile()).toString());

        assertEquals(Fixtures.protocolV2(), Protocol.read(file));
    }

    @Test
    void rejectsABaselineOrObservationOfZero() throws Exception {
        Protocol noBaseline = Fixtures.protocolWith(tree -> tree.put("baselineSeconds", 0));
        Protocol noObservation = Fixtures.protocolWith(tree -> tree.put("observationSeconds", 0));

        assertEquals(List.of("baselineSeconds must be positive"), noBaseline.problems());
        assertEquals(List.of("observationSeconds must be positive"), noObservation.problems());
    }

    @Test
    void rejectsMissingAndNonPositiveValues() throws Exception {
        Protocol protocol = Fixtures.protocolWith(tree -> {
            tree.remove("namespace");
            tree.remove("replicas");
            tree.put("ratePerSecond", -50);
            tree.put("unsentLimitRatio", 0);
            ((ObjectNode) tree.get("workload")).remove("image");
            ((ObjectNode) tree.get("workload")).put("servicePort", 0);
        });

        assertEquals(List.of("namespace is missing", "replicas must be positive", "ratePerSecond must be positive",
                "unsentLimitRatio must be positive", "workload.image is missing",
                "workload.servicePort must be positive"), protocol.problems());
    }

    @Test
    void rejectsAnEmptyApproachListAndAMissingWorkload() throws Exception {
        Protocol protocol = Fixtures.protocolWith(tree -> {
            tree.putArray("approaches");
            tree.remove("workload");
        });

        assertEquals(List.of("approaches is empty", "workload is missing"), protocol.problems());
    }

    @Test
    void rejectsAChangeThatChangesNothing() throws Exception {
        Protocol protocol = Fixtures.protocolWith(tree -> tree.put("targetVersion", "v1"));

        assertEquals(List.of("initialVersion and targetVersion must differ"), protocol.problems());
    }

    @Test
    void rejectsAMissingUnconfiguredVersionAndATriggerTimeoutOfZero() throws Exception {
        Protocol protocol = Fixtures.protocolWith(tree -> {
            tree.remove("unconfiguredVersion");
            tree.put("triggerTimeoutSeconds", 0);
        });

        assertEquals(List.of("unconfiguredVersion is missing", "triggerTimeoutSeconds must be positive"),
                protocol.problems());
    }

    @Test
    void rejectsAnUnconfiguredVersionThatAPayloadOfTheProtocolAlsoUses() throws Exception {
        Protocol asInitial = Fixtures.protocolWith(tree -> tree.put("unconfiguredVersion", "v1"));
        Protocol asTarget = Fixtures.protocolWith(tree -> tree.put("unconfiguredVersion", "v2"));

        assertEquals(List.of("unconfiguredVersion must differ from initialVersion and targetVersion"),
                asInitial.problems());
        assertEquals(List.of("unconfiguredVersion must differ from initialVersion and targetVersion"),
                asTarget.problems());
    }

    @Test
    void readFailsOnAnInvalidFile(@TempDir Path dir) throws Exception {
        Path file = dir.resolve("protocol.json");
        Fixtures.JSON.writeValue(file.toFile(), Fixtures.protocolWith(tree -> tree.put("observationSeconds", 0)));

        IllegalArgumentException failure = assertThrows(IllegalArgumentException.class, () -> Protocol.read(file));
        assertTrue(failure.getMessage().contains("observationSeconds must be positive"), failure.getMessage());
    }

    @Test
    void readFailsOnAnUnknownField(@TempDir Path dir) throws Exception {
        Path file = dir.resolve("protocol.json");
        ObjectNode tree = (ObjectNode) Fixtures.JSON.readTree(Fixtures.PROTOCOL.toFile());
        tree.put("pauseSeconds", 30);
        Files.writeString(file, tree.toString());

        assertThrows(Exception.class, () -> Protocol.read(file));
    }
}
