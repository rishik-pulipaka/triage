import path from "path";
import * as grpc from "@grpc/grpc-js";
import * as protoLoader from "@grpc/proto-loader";
import type { CategorizationResponse } from "./anthropic";

// Server-only gRPC client for the Python classifier microservice.
// Contract: proto/classifier.proto (package triage.classifier.v1).

export interface ClassifyInput {
  raw_text: string;
  customer_name: string;
  customer_segment: string;
  source: string;
}

// Load the .proto contract once and build a client constructor from it.
function loadClassifierCtor(): grpc.ServiceClientConstructor {
  const protoPath = path.join(process.cwd(), "proto", "classifier.proto");
  const definition = protoLoader.loadSync(protoPath, {
    keepCase: true, // field names stay snake_case, matching our JSON
    longs: String,
    enums: String,
    defaults: true,
    oneofs: true,
  });
  const pkg = grpc.loadPackageDefinition(definition) as unknown as {
    triage: { classifier: { v1: { Classifier: grpc.ServiceClientConstructor } } };
  };
  return pkg.triage.classifier.v1.Classifier;
}

// Cache one client per address so we reuse the HTTP/2 connection.
const clients = new Map<string, grpc.Client>();

function getClient(addr: string): grpc.Client {
  let client = clients.get(addr);
  if (!client) {
    const Ctor = loadClassifierCtor();
    // Plaintext is fine for local dev / private network; use TLS creds in prod.
    client = new Ctor(addr, grpc.credentials.createInsecure());
    clients.set(addr, client);
  }
  return client;
}

// Call Classify on the Python service. Rejects on any gRPC error or timeout,
// so the caller can fall back to the direct Anthropic path.
export function classifyViaGrpc(
  input: ClassifyInput,
  addr: string = process.env.CLASSIFIER_GRPC_ADDR ?? ""
): Promise<CategorizationResponse> {
  if (!addr) return Promise.reject(new Error("CLASSIFIER_GRPC_ADDR not set"));
  const client = getClient(addr) as grpc.Client & {
    Classify: (
      req: ClassifyInput,
      opts: { deadline: Date },
      cb: (err: grpc.ServiceError | null, res: CategorizationResponse) => void
    ) => void;
  };
  return new Promise((resolve, reject) => {
    const deadline = new Date(Date.now() + 30_000); // 30s: LLM calls are slow
    client.Classify(input, { deadline }, (err, res) => {
      if (err) reject(err);
      else resolve(res);
    });
  });
}
