import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { validateBody, validateParams, validateQuery } from "../src/middlewares/validate.js";
import { errorHandler } from "../src/middlewares/error.js";

function buildApp() {
  const app = express();
  app.use(express.json());
  app.post("/body", validateBody(z.object({ name: z.string().trim().min(2) })), (req, res) => {
    res.json({ success: true, data: req.body });
  });
  app.get(
    "/query",
    validateQuery(
      z.object({
        page: z.coerce.number().int().positive().default(1),
        search: z.string().optional()
      })
    ),
    (req, res) => {
      res.json({ success: true, data: req.query });
    }
  );
  app.get("/params/:id", validateParams(z.object({ id: z.string().uuid() })), (req, res) => {
    res.json({ success: true, data: req.params });
  });
  app.use(errorHandler);
  return app;
}

describe("validation middleware", () => {
  const app = buildApp();

  it("replaces req.body with parsed data", async () => {
    const response = await request(app).post("/body").send({ name: "  Ada  " });
    expect(response.status).toBe(200);
    expect(response.body.data).toEqual({ name: "Ada" });
  });

  it("exposes coerced and defaulted query values to handlers", async () => {
    const withPage = await request(app).get("/query?page=2&search=backend");
    expect(withPage.status).toBe(200);
    expect(withPage.body.data).toEqual({ page: 2, search: "backend" });

    const defaults = await request(app).get("/query");
    expect(defaults.status).toBe(200);
    expect(defaults.body.data).toEqual({ page: 1 });
  });

  it("returns field-level 400 errors for invalid query, params, and body", async () => {
    const badQuery = await request(app).get("/query?page=0");
    expect(badQuery.status).toBe(400);
    expect(badQuery.body.success).toBe(false);
    expect(badQuery.body.message).toBe("Validation failed");
    expect(badQuery.body.errors).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: "page" })])
    );

    const badParams = await request(app).get("/params/not-a-uuid");
    expect(badParams.status).toBe(400);
    expect(badParams.body.success).toBe(false);
    expect(badParams.body.errors).toEqual([
      {
        field: "id",
        message: expect.any(String)
      }
    ]);

    const badBody = await request(app).post("/body").send({ name: "x" });
    expect(badBody.status).toBe(400);
    expect(badBody.body.errors).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: "name" })])
    );
  });

  it("still exposes validated params to handlers", async () => {
    const id = "00000000-0000-4000-8000-000000000001";
    const response = await request(app).get(`/params/${id}`);
    expect(response.status).toBe(200);
    expect(response.body.data).toEqual({ id });
  });
});
