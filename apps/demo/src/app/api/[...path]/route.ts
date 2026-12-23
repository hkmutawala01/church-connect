import { NextResponse } from "next/server";

export const runtime = "nodejs";

function notFound(method: string) {
  return NextResponse.json(
    { error: `No API route matches ${method} ${"/api/<unknown>"}` },
    { status: 404 }
  );
}

export async function GET() {
  return notFound("GET");
}
export async function POST() {
  return notFound("POST");
}
export async function PUT() {
  return notFound("PUT");
}
export async function PATCH() {
  return notFound("PATCH");
}
export async function DELETE() {
  return notFound("DELETE");
}
