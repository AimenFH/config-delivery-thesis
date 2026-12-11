package at.technikum.thesis.runner;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

class CampaignConfigTest {

    private static final Path CAMPAIGNS = Fixtures.ROOT.resolve("campaigns");

    @Test
    void theThreeCampaignsNeedTwentyAndTenValidRunsInAtMostTwentyFiveBlocks() throws Exception {
        assertEquals(new CampaignConfig("s1", "protocol/protocol-v4.json", "scenarios/s1-valid-change.json",
                20, 25, 20261115L), withoutRunSet(CampaignConfig.read(CAMPAIGNS.resolve("s1.json"))));
        assertEquals(new CampaignConfig("s2", "protocol/protocol-v4.json", "scenarios/s2-invalid-config.json",
                10, 25, 20261115L), withoutRunSet(CampaignConfig.read(CAMPAIGNS.resolve("s2.json"))));
        assertEquals(new CampaignConfig("s3", "protocol/protocol-v4.json", "scenarios/s3-infra-outage.json",
                10, 25, 20261115L), withoutRunSet(CampaignConfig.read(CAMPAIGNS.resolve("s3.json"))));
    }

    @Test
    void theSmokeCampaignsNeedTwoBlocksAndOneBlock() throws Exception {
        assertEquals(new CampaignConfig("s1-smoke", "protocol/protocol-v4.json", "scenarios/s1-valid-change.json",
                2, 2, 20261115L), withoutRunSet(CampaignConfig.read(CAMPAIGNS.resolve("s1-smoke.json"))));
        assertEquals(new CampaignConfig("s2-smoke", "protocol/protocol-v4.json", "scenarios/s2-invalid-config.json",
                1, 1, 20261115L), withoutRunSet(CampaignConfig.read(CAMPAIGNS.resolve("s2-smoke.json"))));
        assertEquals(new CampaignConfig("s3-smoke", "protocol/protocol-v4.json", "scenarios/s3-infra-outage.json",
                1, 1, 20261115L), withoutRunSet(CampaignConfig.read(CAMPAIGNS.resolve("s3-smoke.json"))));
    }

    @Test
    void theOutageSmokeCampaignWithThreeBlocksNeedsThreeValidRunsOfTheSixApproaches() throws Exception {
        CampaignConfig config = CampaignConfig.read(CAMPAIGNS.resolve("s3-smoke-3blocks.json"));

        assertEquals(new CampaignConfig("s3-smoke-3blocks", "protocol/protocol-v4.json",
                "scenarios/s3-infra-outage.json", 3, 3, 20261115L), withoutRunSet(config));
        assertEquals(List.of("way-a", "way-b", "way-c", "way-d", "way-a-hardened", "way-c-hardened"),
                config.approaches());
    }

    @Test
    void theRapidChangesCampaignNeedsTenValidRunsAndItsSmokeCampaignOneBlock() throws Exception {
        assertEquals(new CampaignConfig("s4", "protocol/protocol-v4.json", "scenarios/s4-rapid-changes.json",
                10, 25, 20261115L), withoutRunSet(CampaignConfig.read(CAMPAIGNS.resolve("s4.json"))));
        assertEquals(new CampaignConfig("s4-smoke", "protocol/protocol-v4.json", "scenarios/s4-rapid-changes.json",
                1, 1, 20261115L), withoutRunSet(CampaignConfig.read(CAMPAIGNS.resolve("s4-smoke.json"))));
    }

    @Test
    void theBadConfigRestartCampaignNeedsTenValidRunsAndItsSmokeCampaignOneBlock() throws Exception {
        assertEquals(new CampaignConfig("s5", "protocol/protocol-v4.json", "scenarios/s5-bad-config-restart.json",
                10, 25, 20261115L), withoutRunSet(CampaignConfig.read(CAMPAIGNS.resolve("s5.json"))));
        assertEquals(new CampaignConfig("s5-smoke", "protocol/protocol-v4.json",
                "scenarios/s5-bad-config-restart.json", 1, 1, 20261115L),
                withoutRunSet(CampaignConfig.read(CAMPAIGNS.resolve("s5-smoke.json"))));
    }

    @Test
    void everyCampaignLoadsItsProtocolScenarioAndTheFourApproaches() throws Exception {
        for (String name : List.of("s1", "s2", "s3", "s4", "s5",
                "s1-smoke", "s2-smoke", "s3-smoke", "s4-smoke", "s5-smoke")) {
            CampaignConfig config = CampaignConfig.read(CAMPAIGNS.resolve(name + ".json"));

            CampaignConfig.Loaded loaded = config.load(Fixtures.ROOT);

            assertEquals(config, loaded.config());
            assertEquals(Fixtures.protocolV4(), loaded.protocol());
            assertEquals(Scenario.read(Fixtures.ROOT.resolve(config.scenario())), loaded.scenario());
            assertEquals(List.of("way-a", "way-b", "way-c", "way-d", "way-a-hardened", "way-b-hardened", "way-c-hardened"),
                    loaded.approaches().stream().map(ApproachDescriptor::name).toList());
        }
    }

    @Test
    void the_full_and_the_smoke_campaigns_use_protocol_version_four() throws Exception {
        for (String name : List.of("s1", "s2", "s3", "s4", "s5")) {
            assertEquals(4, CampaignConfig.read(CAMPAIGNS.resolve(name + ".json")).load(Fixtures.ROOT)
                    .protocol().protocolVersion(), name);
            assertEquals(4, CampaignConfig.read(CAMPAIGNS.resolve(name + "-smoke.json")).load(Fixtures.ROOT)
                    .protocol().protocolVersion(), name + "-smoke");
        }
    }

    @Test
    void reportsMissingFields() {
        CampaignConfig config = new CampaignConfig(null, null, null, 0, 0, 0);

        assertEquals(List.of("name is missing", "protocol is missing", "scenario is missing",
                "validRuns must be at least 1"), config.problems());
    }

    @Test
    void validRunsMustFitIntoTheBlocks() {
        CampaignConfig config = new CampaignConfig("test", "p.json", "s.json", 21, 20, 1);

        assertEquals(List.of("validRuns must be at most maxBlocks"), config.problems());
    }

    @Test
    void aCampaignCannotRunMoreBlocksThanTheProtocolAllows() throws Exception {
        CampaignConfig tooMany = new CampaignConfig("test", "p.json", "s.json", 20, 26, 1);
        CampaignConfig atTheLimit = new CampaignConfig("test", "p.json", "s.json", 20, 25, 1);

        assertEquals(List.of("maxBlocks must be at most 25, the limit of the protocol"),
                tooMany.problems(Fixtures.protocol()));
        assertEquals(List.of(), atTheLimit.problems(Fixtures.protocol()));
    }

    @Test
    void loadFailsWhenTheCampaignExceedsTheProtocol() {
        CampaignConfig config = new CampaignConfig("test", "protocol/protocol-v1.json",
                "scenarios/s1-valid-change.json", 20, 26, 1);

        assertThrows(IllegalArgumentException.class, () -> config.load(Fixtures.ROOT));
    }

    @Test
    void readFailsOnAnInvalidFile(@TempDir Path dir) throws Exception {
        Path file = dir.resolve("bad.json");
        Files.writeString(file, "{\"name\":\"bad\",\"protocol\":\"p.json\",\"scenario\":\"s.json\","
                + "\"validRuns\":0,\"maxBlocks\":1,\"seed\":1}");

        assertThrows(IllegalArgumentException.class, () -> CampaignConfig.read(file));
    }

    @Test
    void readFailsOnTheTimingFieldsOfTheOldFormat(@TempDir Path dir) throws Exception {
        Path file = dir.resolve("old.json");
        Files.writeString(file, "{\"name\":\"old\",\"protocol\":\"p.json\",\"scenario\":\"s.json\","
                + "\"validRuns\":1,\"maxBlocks\":1,\"seed\":1,\"durationSeconds\":90}");

        assertThrows(Exception.class, () -> CampaignConfig.read(file));
        assertThrows(Exception.class, () -> CampaignConfig.read(CAMPAIGNS.resolve("legacy/scenario-1.json")));
    }

    @Test
    void without_an_approaches_list_a_campaign_runs_every_approach_of_its_protocol() throws Exception {
        CampaignConfig.Loaded loaded = new CampaignConfig("c", "protocol/protocol-v4.json",
                "scenarios/s1-valid-change.json", 1, 1, 4).load(Fixtures.ROOT);

        assertEquals(List.of("way-a", "way-b", "way-c", "way-d", "way-a-hardened", "way-b-hardened", "way-c-hardened"), loaded.runs());
    }

    @Test
    void with_an_approaches_list_only_those_run_and_every_approach_of_the_protocol_stays_loaded() throws Exception {
        CampaignConfig.Loaded loaded = new CampaignConfig("c", "protocol/protocol-v4.json",
                "scenarios/s1-valid-change.json", 1, 1, 4, List.of("way-d", "way-b")).load(Fixtures.ROOT);

        assertEquals(List.of("way-d", "way-b"), loaded.runs());
        assertEquals(List.of("way-a", "way-b", "way-c", "way-d", "way-a-hardened", "way-b-hardened", "way-c-hardened"),
                loaded.approaches().stream().map(ApproachDescriptor::name).toList());
    }

    @Test
    void an_approach_that_the_protocol_does_not_list_is_a_problem() throws Exception {
        CampaignConfig config = new CampaignConfig("c", "p", "s", 1, 1, 4, List.of("way-a", "way-x"));

        assertEquals(List.of("approaches names way-x, which the protocol does not list"),
                config.problems(Fixtures.protocolV4(), defaults()));
    }

    @Test
    void an_approach_listed_twice_is_a_problem() throws Exception {
        CampaignConfig config = new CampaignConfig("c", "p", "s", 1, 1, 4, List.of("way-a", "way-a"));

        assertEquals(List.of("approaches lists way-a twice"), config.problems(Fixtures.protocolV4(), defaults()));
    }

    @Test
    void an_empty_approaches_list_is_a_problem() throws Exception {
        CampaignConfig config = new CampaignConfig("c", "p", "s", 1, 1, 4, List.of());

        assertEquals(List.of("approaches is empty"), config.problems(Fixtures.protocolV4(), defaults()));
    }

    @Test
    void a_variant_of_an_approach_that_the_protocol_does_not_list_is_a_problem() throws Exception {
        List<ApproachDescriptor> descriptors = new java.util.ArrayList<>(defaults());
        descriptors.add(variant("way-x-hardened", "way-x"));
        CampaignConfig config = new CampaignConfig("c", "p", "s", 1, 1, 4);

        assertEquals(List.of("way-x-hardened is a variant of way-x, which the protocol does not list"),
                config.problems(Fixtures.protocolV4(), descriptors));
    }

    @Test
    void a_variant_of_another_variant_is_a_problem() throws Exception {
        List<ApproachDescriptor> descriptors = new java.util.ArrayList<>(defaults());
        descriptors.add(variant("way-a-hardened", "way-a"));
        descriptors.add(variant("way-a-twice", "way-a-hardened"));
        CampaignConfig config = new CampaignConfig("c", "p", "s", 1, 1, 4);

        assertEquals(List.of("way-a-twice is a variant of way-a-hardened, which is itself a variant"),
                config.problems(Fixtures.protocolV4(), descriptors));
    }

    private static List<ApproachDescriptor> defaults() throws Exception {
        List<ApproachDescriptor> descriptors = new java.util.ArrayList<>();
        for (String name : List.of("way-a", "way-b", "way-c", "way-d")) {
            descriptors.add(ApproachDescriptor.read(Fixtures.ROOT.resolve("approaches/" + name + "/approach.json")));
        }
        return descriptors;
    }

    private static ApproachDescriptor variant(String name, String of) throws Exception {
        return Fixtures.changed(Fixtures.ROOT.resolve("approaches/way-a/approach.json"), ApproachDescriptor.class,
                tree -> tree.put("name", name).put("variantOf", of));
    }

    @Test
    void each_campaign_runs_the_hardened_variants_only_where_their_setting_acts() throws Exception {
        List<String> defaults = List.of("way-a", "way-b", "way-c", "way-d");
        java.util.Map<String, List<String>> expected = new java.util.LinkedHashMap<>();
        expected.put("s1", defaults);
        expected.put("s2", List.of("way-a", "way-b", "way-c", "way-d", "way-b-hardened"));
        expected.put("s3", List.of("way-a", "way-b", "way-c", "way-d", "way-a-hardened", "way-c-hardened"));
        expected.put("s4", defaults);
        expected.put("s5", List.of("way-a", "way-b", "way-c", "way-d", "way-b-hardened"));
        expected.put("s1-hardened-control", List.of("way-a", "way-b", "way-c", "way-a-hardened", "way-b-hardened",
                "way-c-hardened"));
        for (var entry : expected.entrySet()) {
            for (String file : List.of(entry.getKey() + ".json", entry.getKey() + "-smoke.json")) {
                CampaignConfig.Loaded loaded = CampaignConfig.read(CAMPAIGNS.resolve(file)).load(Fixtures.ROOT);
                assertEquals(entry.getValue(), loaded.runs(), file);
                assertEquals(7, loaded.approaches().size(), file);
            }
        }
    }

    @Test
    void the_hardened_control_campaign_measures_s1_with_five_valid_runs_and_its_smoke_campaign_one() throws Exception {
        CampaignConfig full = CampaignConfig.read(CAMPAIGNS.resolve("s1-hardened-control.json"));
        CampaignConfig smoke = CampaignConfig.read(CAMPAIGNS.resolve("s1-hardened-control-smoke.json"));

        assertEquals(List.of("scenarios/s1-valid-change.json", 5, 25), List.of(full.scenario(), full.validRuns(),
                full.maxBlocks()));
        assertEquals(List.of("scenarios/s1-valid-change.json", 1, 1), List.of(smoke.scenario(), smoke.validRuns(),
                smoke.maxBlocks()));
    }

    private static CampaignConfig withoutRunSet(CampaignConfig config) {
        return new CampaignConfig(config.name(), config.protocol(), config.scenario(), config.validRuns(),
                config.maxBlocks(), config.seed());
    }
}
