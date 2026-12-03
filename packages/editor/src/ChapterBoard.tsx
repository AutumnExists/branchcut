import React, { useMemo } from "react";
import { Background, Controls, Handle, MarkerType, Position, ReactFlow, type Connection, type Edge, type Node, type NodeProps, type NodeTypes } from "@xyflow/react";
import { deriveChapterConnections, type Chapter, type StoryBundle } from "@branchcut/core";

type BoardData = { chapter: Chapter; nodeCount: number; choiceCount: number; endingCount: number; start: boolean; onOpen: (id: string) => void } & Record<string, unknown>;

function ChapterCard({ data }: NodeProps<Node<BoardData>>) {
  const { chapter, nodeCount, choiceCount, endingCount, start, onOpen } = data;
  return <div className="ch-card" style={{ borderTopColor: chapter.color ?? "#38bdf8" }} onDoubleClick={() => onOpen(chapter.id)}>
    <Handle type="target" id="manual-in" position={Position.Left} className="ch-manual-handle" />
    <Handle type="target" id="auto-in" position={Position.Top} isConnectable={false} className="ch-auto-handle" />
    <strong>{chapter.title}</strong><p>{chapter.summary || "챕터 내용을 입력하세요"}</p>
    <div className="ch-badges">{start && <span>START</span>}<span>노드 {nodeCount}</span><span>선택지 {choiceCount}</span><span>엔딩/함정 {endingCount}</span></div>
    <button type="button" className="ed-btn" onClick={() => onOpen(chapter.id)}>디테일 열기</button>
    <Handle type="source" id="manual-out" position={Position.Right} className="ch-manual-handle" />
    <Handle type="source" id="auto-out" position={Position.Bottom} isConnectable={false} className="ch-auto-handle" />
  </div>;
}

const nodeTypes: NodeTypes = { chapter: ChapterCard };

export function ChapterBoard({ bundle, onUpdate, onOpen, onSelectNode }: { bundle: StoryBundle; onUpdate: (fn: (prev: StoryBundle) => StoryBundle) => void; onOpen: (id: string) => void; onSelectNode: (chapterId: string, nodeId: string) => void }) {
  const [selected, setSelected] = React.useState<{ type: "chapter" | "manual" | "auto"; id: string } | null>(null);
  const chapters = bundle.graph.chapters ?? [];
  const connections = useMemo(() => deriveChapterConnections(bundle), [bundle]);
  const nodes: Node<BoardData>[] = chapters.map((chapter) => {
    const members = bundle.graph.nodes.filter((node) => node.chapterId === chapter.id);
    return { id: chapter.id, type: "chapter", position: chapter.position, data: { chapter, nodeCount: members.length, choiceCount: members.reduce((sum, node) => sum + (node.type === "branch" ? node.choices.length : 0), 0), endingCount: members.filter((node) => node.type === "ending").length, start: members.some((node) => node.id === bundle.graph.startNodeId), onOpen } };
  });
  const edges: Edge[] = [
    ...(bundle.graph.chapterEdges ?? []).map((edge) => ({ id: `manual:${edge.id}`, source: edge.sourceChapterId, target: edge.targetChapterId, sourceHandle: "manual-out", targetHandle: "manual-in", label: edge.label || "기획", style: { stroke: "#a855f7", strokeWidth: 2, strokeDasharray: "6 4" }, markerEnd: { type: MarkerType.ArrowClosed, color: "#a855f7" } })),
    ...connections.map((edge) => ({ id: `auto:${edge.sourceChapterId}:${edge.targetChapterId}`, source: edge.sourceChapterId, target: edge.targetChapterId, sourceHandle: "auto-out", targetHandle: "auto-in", label: `노드 연결 ${edge.links.length}`, style: { stroke: "#10b981", strokeWidth: 2.5 }, markerEnd: { type: MarkerType.ArrowClosed, color: "#10b981" } }))
  ];
  const addChapter = () => onUpdate((prev) => ({ ...prev, graph: { ...prev.graph, chapters: [...(prev.graph.chapters ?? []), { id: `ch_${Date.now().toString(36)}`, title: "새 챕터", summary: "", color: "#38bdf8", position: { x: chapters.length * 340, y: 100 } }] } }));
  const onConnect = (connection: Connection) => { if (!connection.source || !connection.target || connection.source === connection.target) return; onUpdate((prev) => ({ ...prev, graph: { ...prev.graph, chapterEdges: [...(prev.graph.chapterEdges ?? []), { id: `edge_${Date.now().toString(36)}`, sourceChapterId: connection.source, targetChapterId: connection.target }] } })); };
  const chosenChapter = selected?.type === "chapter" ? chapters.find((c) => c.id === selected.id) : undefined;
  const chosenManual = selected?.type === "manual" ? bundle.graph.chapterEdges?.find((e) => e.id === selected.id) : undefined;
  const chosenAuto = selected?.type === "auto" ? connections.find((e) => `${e.sourceChapterId}:${e.targetChapterId}` === selected.id) : undefined;
  return <div className="ch-workspace"><div className="ch-main"><div className="ch-toolbar"><button className="ed-btn" onClick={addChapter}>+ 챕터 추가</button><button className="ed-btn" onClick={() => onUpdate((prev) => ({ ...prev, graph: { ...prev.graph, chapters: prev.graph.chapters?.map((ch, i) => ({ ...ch, position: { x: i * 340, y: 100 } })) } }))}>정렬</button><span className="ch-legend"><i className="ch-manual-line" /> 수동 연결 (기획)　<i className="ch-auto-line" /> 자동 연결 (노드)</span></div><ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} fitView onConnect={onConnect} onNodeClick={(_, n) => setSelected({ type: "chapter", id: n.id })} onEdgeClick={(_, e) => setSelected(e.id.startsWith("manual:") ? { type: "manual", id: e.id.slice(7) } : { type: "auto", id: e.id.slice(5) })} onNodeDragStop={(_, n) => onUpdate((prev) => ({ ...prev, graph: { ...prev.graph, chapters: prev.graph.chapters?.map((ch) => ch.id === n.id ? { ...ch, position: n.position } : ch) } }))} colorMode="dark"><Background /><Controls /></ReactFlow></div><aside className="ch-inspector">{chosenChapter && <><h3>챕터 설정</h3><label>제목<input value={chosenChapter.title} onChange={(e) => onUpdate((prev) => ({ ...prev, graph: { ...prev.graph, chapters: prev.graph.chapters?.map((ch) => ch.id === chosenChapter.id ? { ...ch, title: e.target.value } : ch) } }))} /></label><label>요약<textarea rows={7} value={chosenChapter.summary ?? ""} onChange={(e) => onUpdate((prev) => ({ ...prev, graph: { ...prev.graph, chapters: prev.graph.chapters?.map((ch) => ch.id === chosenChapter.id ? { ...ch, summary: e.target.value } : ch) } }))} /></label><label>강조색<input type="color" value={chosenChapter.color ?? "#38bdf8"} onChange={(e) => onUpdate((prev) => ({ ...prev, graph: { ...prev.graph, chapters: prev.graph.chapters?.map((ch) => ch.id === chosenChapter.id ? { ...ch, color: e.target.value } : ch) } }))} /></label><button className="ed-btn" onClick={() => onOpen(chosenChapter.id)}>디테일 열기</button><button className="ed-btn" disabled={chapters.length < 2} onClick={() => { const replacement = chapters.find((ch) => ch.id !== chosenChapter.id); if (!replacement || !window.confirm(`노드를 ${replacement.title}로 이동하고 챕터를 삭제할까요?`)) return; onUpdate((prev) => ({ ...prev, graph: { ...prev.graph, chapters: prev.graph.chapters?.filter((ch) => ch.id !== chosenChapter.id), chapterEdges: prev.graph.chapterEdges?.filter((e) => e.sourceChapterId !== chosenChapter.id && e.targetChapterId !== chosenChapter.id), nodes: prev.graph.nodes.map((n) => n.chapterId === chosenChapter.id ? { ...n, chapterId: replacement.id } : n) } })); setSelected(null); }}>챕터 삭제</button></>}{chosenManual && <><h3>수동 연결</h3><label>라벨<input value={chosenManual.label ?? ""} onChange={(e) => onUpdate((prev) => ({ ...prev, graph: { ...prev.graph, chapterEdges: prev.graph.chapterEdges?.map((edge) => edge.id === chosenManual.id ? { ...edge, label: e.target.value } : edge) } }))} /></label><button className="ed-btn" onClick={() => { onUpdate((prev) => ({ ...prev, graph: { ...prev.graph, chapterEdges: prev.graph.chapterEdges?.filter((edge) => edge.id !== chosenManual.id) } })); setSelected(null); }}>연결 삭제</button></>}{chosenAuto && <><h3>실제 연결된 노드 목록</h3>{chosenAuto.links.map((link, index) => <button key={index} className="ed-btn ch-link" onClick={() => onSelectNode(chosenAuto.sourceChapterId, link.sourceNodeId)}>{bundle.graph.nodes.find((n) => n.id === link.sourceNodeId)?.title} → {bundle.graph.nodes.find((n) => n.id === link.targetNodeId)?.title}</button>)}</>}</aside></div>;
}
