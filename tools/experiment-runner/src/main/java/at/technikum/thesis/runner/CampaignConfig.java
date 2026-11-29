package at.technikum.thesis.runner;

import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

public record CampaignConfig(
        String name,
        String protocol,
        String scenario,
        int validRuns,
        int maxBlocks,
        long seed,
        List<String> approaches
) {

    public CampaignConfig(String name, String protocol, String scenario, int validRuns, int maxBlocks, long seed) {
        this(name, protocol, scenario, validRuns, maxBlocks, seed, null);
    }

    public record Loaded(
            CampaignConfig config,
            Protocol protocol,
            Scenario scenario,
            List<ApproachDescriptor> approaches,
            List<String> runs
    ) {

        public Loaded(CampaignConfig config, Protocol protocol, Scenario scenario,
                      List<ApproachDescriptor> approaches) {
            this(config, protocol, scenario, approaches, approaches.stream().map(ApproachDescriptor::name).toList());
        }
    }

    public static CampaignConfig read(Path file) throws IOException {
        CampaignConfig config = new ObjectMapper()
                .enable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES)
                .readValue(file.toFile(), CampaignConfig.class);
        List<String> problems = config.problems();
        if (!problems.isEmpty()) {
            throw new IllegalArgumentException(file + ": " + String.join("; ", problems));
        }
        return config;
    }

    public Loaded load() throws IOException {
        return load(Path.of(""));
    }

    public Loaded load(Path root) throws IOException {
        Protocol loadedProtocol = Protocol.read(root.resolve(protocol));
        List<String> problems = problems(loadedProtocol);
        if (!problems.isEmpty()) {
            throw new IllegalArgumentException("campaign " + name + ": " + String.join("; ", problems));
        }
        Path scenarioFile = root.resolve(scenario);
        Scenario loadedScenario = Scenario.read(scenarioFile);
        List<String> scenarioProblems = loadedScenario.problems(loadedProtocol);
        if (!scenarioProblems.isEmpty()) {
            throw new IllegalArgumentException(scenarioFile + ": " + String.join("; ", scenarioProblems));
        }
        List<ApproachDescriptor> descriptors = new ArrayList<>();
        for (String approach : loadedProtocol.approaches()) {
            descriptors.add(ApproachDescriptor.read(root.resolve(approach)));
        }
        List<String> setProblems = problems(loadedProtocol, descriptors);
        if (!setProblems.isEmpty()) {
            throw new IllegalArgumentException("campaign " + name + ": " + String.join("; ", setProblems));
        }
        List<String> runs = approaches == null
                ? descriptors.stream().map(ApproachDescriptor::name).toList()
                : List.copyOf(approaches);
        return new Loaded(this, loadedProtocol, loadedScenario, List.copyOf(descriptors), runs);
    }

    public List<String> problems() {
        List<String> problems = new ArrayList<>();
        if (name == null || name.isBlank()) {
            problems.add("name is missing");
        }
        if (protocol == null || protocol.isBlank()) {
            problems.add("protocol is missing");
        }
        if (scenario == null || scenario.isBlank()) {
            problems.add("scenario is missing");
        }
        if (validRuns < 1) {
            problems.add("validRuns must be at least 1");
        }
        if (validRuns > maxBlocks) {
            problems.add("validRuns must be at most maxBlocks");
        }
        return problems;
    }

    public List<String> problems(Protocol loadedProtocol, List<ApproachDescriptor> descriptors) {
        List<String> problems = new ArrayList<>();
        Map<String, ApproachDescriptor> byName = new LinkedHashMap<>();
        descriptors.forEach(descriptor -> byName.put(descriptor.name(), descriptor));
        if (approaches != null) {
            if (approaches.isEmpty()) {
                problems.add("approaches is empty");
            }
            Set<String> seen = new HashSet<>();
            for (String approach : approaches) {
                if (!byName.containsKey(approach)) {
                    problems.add("approaches names " + approach + ", which the protocol does not list");
                } else if (!seen.add(approach)) {
                    problems.add("approaches lists " + approach + " twice");
                }
            }
        }
        for (ApproachDescriptor descriptor : descriptors) {
            String of = descriptor.variantOf();
            if (of == null) {
                continue;
            }
            if (!byName.containsKey(of)) {
                problems.add(descriptor.name() + " is a variant of " + of + ", which the protocol does not list");
            } else if (byName.get(of).variantOf() != null) {
                problems.add(descriptor.name() + " is a variant of " + of + ", which is itself a variant");
            }
        }
        return problems;
    }

    public List<String> problems(Protocol loadedProtocol) {
        List<String> problems = problems();
        if (maxBlocks > loadedProtocol.maxBlocks()) {
            problems.add("maxBlocks must be at most " + loadedProtocol.maxBlocks() + ", the limit of the protocol");
        }
        return problems;
    }
}
