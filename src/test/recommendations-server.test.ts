import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ stream: vi.fn(), read: vi.fn(), upsert: vi.fn(), load: vi.fn() }));
vi.mock("@lovable.dev/ai-gateway", async (original) => ({ ...await original<typeof import("@lovable.dev/ai-gateway")>(), streamResponse: mocks.stream }));
vi.mock("@/lib/api", () => ({ loadRecommendationSchedule: mocks.load }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: mocks.read }) }), upsert: mocks.upsert }) } }));
import { handleRecommendations } from "@/lib/ai/recommendations.server";
import { PaymentRequiredError } from "@lovable.dev/ai-gateway";

function request(description = "Quero notícias") {
  return new Request("http://localhost:8080/api/recommendations", { method: "POST", headers: { Origin: "http://localhost:8080", "Content-Type": "application/json" }, body: JSON.stringify({ description }) });
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.read.mockResolvedValue({ data: null, error: null });
  mocks.load.mockResolvedValue({ channels: [{ id: "news", name: "Notícias TV", categories: [2], url: "https://example.com/player" }], categories: [{ id: 2, name: "Notícias" }], epg: {}, scheduleAvailable: false });
});
describe("recommendation source and access", () => {
  it("does not call AI or reload the catalog while credit access is blocked", async () => {
    mocks.read.mockResolvedValue({ data: { status: 402, message: "Not enough credits" }, error: null });
    const response = await handleRecommendations(request());
    expect(response.status).toBe(402);
    expect((await response.json()).message).toContain("falta de créditos");
    expect(mocks.stream).not.toHaveBeenCalled();
    expect(mocks.load).not.toHaveBeenCalled();
  });
  it("sends our category knowledge and filters invented IDs from the streamed answer", async () => {
    mocks.stream.mockImplementation(async () => (async function* () {
      yield { type: "response.output_text.delta", delta: JSON.stringify({ summary: "Canal do catálogo, sem horário confirmado.", selections: [{ candidateId: "channel:news", reason: "Categoria Notícias" }, { candidateId: "invented", reason: "Não existe" }] }) };
      yield { type: "response.completed" };
    })());
    const response = await handleRecommendations(request());
    const events = (await response.text()).trim().split("\n").map((line) => JSON.parse(line));
    const result = events.find((e) => e.type === "result");
    expect(result.recommendations).toHaveLength(1);
    expect(result.recommendations[0]).toMatchObject({ channelId: "news", status: "channel", start: null });
    expect(result.scheduleAvailable).toBe(false);
    const [payload, options] = mocks.stream.mock.calls[0] ?? [];
    expect(JSON.parse(payload.input).candidates[0].categories).toEqual(["Notícias"]);
    expect(payload.tools).toBeUndefined();
    expect(options.maxRetries).toBe(0);
  });
  it("rejects callers from another origin before reading state or calling AI", async () => {
    const response = await handleRecommendations(new Request("http://localhost:8080/api/recommendations", { method: "POST", headers: { Origin: "https://other.example" }, body: "{}" }));
    expect(response.status).toBe(403);
    expect(mocks.read).not.toHaveBeenCalled();
    expect(mocks.stream).not.toHaveBeenCalled();
  });
  it("persists a new credit denial without retrying inference", async () => {
    mocks.stream.mockRejectedValue(new PaymentRequiredError("Not enough credits", { httpStatus: 402 }));
    const response = await handleRecommendations(request());
    const events = (await response.text()).trim().split("\n").map((line) => JSON.parse(line));
    expect(events.find((e) => e.type === "error")).toMatchObject({ status: 402 });
    expect(mocks.upsert).toHaveBeenCalledWith(expect.objectContaining({ id: "recommendations", status: 402 }));
    expect(mocks.stream).toHaveBeenCalledTimes(1);
  });
});