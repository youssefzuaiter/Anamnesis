"use server";

import { revalidatePath } from "next/cache";
import { requireUserId } from "@/lib/session";
import { type ApiResponse, ok, toApiResponse } from "@/lib/api-response";
import type { CanvasView, CollectionAdded, LinkedNote, Sources } from "@/lib/canvas";
import * as service from "@/services/canvas-service";

/**
 * The account always comes from the session. The browser sends a board id, a card or line id, and what was typed or dragged;
 * the service checks every id against the account again and never takes a list of rows from the browser.
 */
const refreshList = () => revalidatePath("/canvas");

async function run<T>(work: (userId: string) => Promise<T>, list = false): Promise<ApiResponse<T>> {
  try {
    const result = await work(await requireUserId());
    if (list) refreshList();
    return ok(result);
  } catch (error) {
    return toApiResponse(error);
  }
}

export async function createCanvasAction(name: unknown): Promise<ApiResponse<{ id: string }>> {
  return run((u) => service.createCanvas(u, name), true);
}
export async function renameCanvasAction(id: unknown, name: unknown): Promise<ApiResponse<true>> {
  return run(async (u) => (await service.renameCanvas(u, id, name), true as const), true);
}
export async function deleteCanvasAction(id: unknown): Promise<ApiResponse<true>> {
  return run(async (u) => (await service.deleteCanvas(u, id), true as const), true);
}

export async function addCardAction(canvasId: unknown, card: unknown): Promise<ApiResponse<CanvasView>> {
  return run((u) => service.addCard(u, canvasId, card), true);
}
export async function moveCardAction(canvasId: unknown, cardId: unknown, x: unknown, y: unknown): Promise<ApiResponse<true>> {
  return run(async (u) => (await service.moveCard(u, canvasId, cardId, x, y), true as const));
}
export async function setGroupAction(canvasId: unknown, cardId: unknown, group: unknown): Promise<ApiResponse<CanvasView>> {
  return run((u) => service.setGroup(u, canvasId, cardId, group));
}
export async function setColorAction(canvasId: unknown, cardId: unknown, color: unknown): Promise<ApiResponse<CanvasView>> {
  return run((u) => service.setColor(u, canvasId, cardId, color));
}
export async function setTextAction(canvasId: unknown, cardId: unknown, text: unknown): Promise<ApiResponse<CanvasView>> {
  return run((u) => service.setText(u, canvasId, cardId, text));
}
export async function removeCardAction(canvasId: unknown, cardId: unknown): Promise<ApiResponse<CanvasView>> {
  return run((u) => service.removeCard(u, canvasId, cardId), true);
}

export async function addLineAction(canvasId: unknown, a: unknown, b: unknown): Promise<ApiResponse<CanvasView>> {
  return run((u) => service.addLine(u, canvasId, a, b));
}
export async function setLineLabelAction(canvasId: unknown, lineId: unknown, label: unknown): Promise<ApiResponse<CanvasView>> {
  return run((u) => service.setLineLabel(u, canvasId, lineId, label));
}
export async function removeLineAction(canvasId: unknown, lineId: unknown): Promise<ApiResponse<CanvasView>> {
  return run((u) => service.removeLine(u, canvasId, lineId));
}

export async function sourcesAction(canvasId: unknown, query: unknown): Promise<ApiResponse<Sources>> {
  return run((u) => service.sources(u, canvasId, query));
}
export async function linkedNotesAction(canvasId: unknown, cardId: unknown): Promise<ApiResponse<LinkedNote[]>> {
  return run((u) => service.linkedNotes(u, canvasId, cardId));
}
export async function addLinkedNotesAction(canvasId: unknown, cardId: unknown): Promise<ApiResponse<CanvasView>> {
  return run((u) => service.addLinkedNotes(u, canvasId, cardId), true);
}
export async function addCollectionAction(canvasId: unknown, collectionId: unknown): Promise<ApiResponse<CollectionAdded>> {
  return run((u) => service.addCollection(u, canvasId, collectionId), true);
}
export async function removeCardsAction(canvasId: unknown, cardIds: unknown): Promise<ApiResponse<CanvasView>> {
  return run((u) => service.removeCards(u, canvasId, cardIds), true);
}
