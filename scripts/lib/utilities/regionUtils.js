import {effectUtils} from './effectUtils.js';
import {genericUtils} from '../../utils.js';
async function createRegions(regionDatas, scene, {parentEntity, excludeGPSRegionHandling = true, origin} = {}) {
    if (origin) regionDatas.forEach(regionData => {
        genericUtils.setProperty(regionData, 'flags.chris-premades.region.originUuid', origin.uuid);
    });
    let regions = await genericUtils.createEmbeddedDocuments(scene, 'Region', regionDatas);
    if (excludeGPSRegionHandling) {
        regionDatas.forEach(i => {
            genericUtils.setProperty(i, 'flags.gambits-premades.excludeGRegionHandling', true);
        });
    }
    console.log(regions);
    if (parentEntity) await effectUtils.addDependent(parentEntity, regions);
    return regions;
}
function templateToRegionShape(template, {hole = false} = {}) {
    let origShape = template.object.shape ?? template.object._computeShape();
    let points = origShape.points ?? origShape.toPolygon().points;
    return {
        hole: hole,
        type: 'polygon',
        points: points.map((pt, ind) => ind % 2 ? pt + template.y : pt + template.x)
    };
}
/**
 * v14: convert a legacy MeasuredTemplate template data payload (t, x, y, distance,
 * direction, angle, width) into a Region shapes[0] entry. Used by AOE spell macros
 * that previously created MeasuredTemplates directly.
 */
function templateDataToRegionShape(templateData, {hole = false} = {}) {
    let scene = canvas.scene;
    let pixelsPerUnit = scene.grid.size / scene.grid.distance;
    let distancePx = (templateData.distance ?? 0) * pixelsPerUnit;
    let dirRad = Math.toRadians(templateData.direction ?? 0);
    switch (templateData.t) {
        case 'circle': {
            return {hole, type: 'circle', x: templateData.x, y: templateData.y, radius: distancePx};
        }
        case 'cone': {
            let angleRad = Math.toRadians(templateData.angle ?? 53);
            let p1x = templateData.x + distancePx * Math.cos(dirRad - angleRad / 2);
            let p1y = templateData.y + distancePx * Math.sin(dirRad - angleRad / 2);
            let p2x = templateData.x + distancePx * Math.cos(dirRad + angleRad / 2);
            let p2y = templateData.y + distancePx * Math.sin(dirRad + angleRad / 2);
            return {hole, type: 'polygon', points: [templateData.x, templateData.y, p1x, p1y, p2x, p2y]};
        }
        case 'rect': {
            let dist = distancePx;
            return {hole, type: 'rectangle', x: templateData.x, y: templateData.y, width: dist, height: dist};
        }
        case 'ray': {
            let widthPx = (templateData.width ?? 1) * pixelsPerUnit;
            let halfW = widthPx / 2;
            let perpX = -Math.sin(dirRad) * halfW;
            let perpY = Math.cos(dirRad) * halfW;
            let endX = templateData.x + distancePx * Math.cos(dirRad);
            let endY = templateData.y + distancePx * Math.sin(dirRad);
            return {
                hole, type: 'polygon',
                points: [
                    templateData.x + perpX, templateData.y + perpY,
                    templateData.x - perpX, templateData.y - perpY,
                    endX - perpX, endY - perpY,
                    endX + perpX, endY + perpY
                ]
            };
        }
        default:
            return {hole, type: 'circle', x: templateData.x, y: templateData.y, radius: distancePx};
    }
}
/**
 * v14: convert a legacy MeasuredTemplate template data payload into a Region
 * create payload (with `shapes`). Preserves x/y/origin/visibility info via the
 * shape itself; behaviors and other Region-specific config are left to callers.
 */
function templateDataToRegionData(templateData, {name, hole = false, hidden = false, flags} = {}) {
    return {
        name: name ?? templateData.name ?? 'Template',
        shapes: [templateDataToRegionShape(templateData, {hole})],
        visibility: hidden ? 0 : (templateData.visibility ?? 2),
        ...(flags ? {flags} : {})
    };
}
function getCastData(region) {
    return region.flags['chris-premades']?.castData;
}
function getCastLevel(region) {
    return getCastData(region)?.castLevel;
}
function getBaseLevel(region) {
    return getCastData(region)?.baseLevel;
}
async function setCastData(region, data) {
    await region.setFlag('chris-premades', 'castData', data);
}
async function setCastLevel(region, level) {
    let data = getCastData(region) ?? {};
    data.castLevel = level;
    await setCastData(region, data);
}
async function setBaseLevel(region, level) {
    let data = getCastData(region) ?? {};
    data.baseLevel = level;
    await setCastData(region, data);
}
function getSaveDC(region) {
    return getCastData(region)?.saveDC;
}
async function setSaveDC(region, dc) {
    let data = getCastData(region) ?? {};
    data.saveDC = dc;
    await setCastData(region, data);
}
function rayIntersectsRegion(region, ray) {
    return getIntersections(region, ray.A, ray.B, true);
}
function getIntersections(region, A, B, boolOnly = false) {
    let totalIntersections = [];
    region.polygons.forEach(shape => {
        if (boolOnly && totalIntersections.length) return;
        if (shape.segmentIntersections) {
            let intersections = shape.segmentIntersections(A, B);
            totalIntersections.push(... intersections);
        } else {
            let intersections = [];
            let points = shape.points;
            for (let i = 0; i < points.length; i += 2) {
                let currCoord = {
                    x: points[i],
                    y: points[i + 1]
                };
                let nextCoord = {
                    x: points[(i + 2) % points.length],
                    y: points[(i + 3) % points.length]
                };
                if (foundry.utils.lineSegmentIntersects(A, B, currCoord, nextCoord)) {
                    totalIntersections.push(foundry.utils.lineLineIntersection(A, B, currCoord, nextCoord));
                    if (boolOnly) return true;
                }
            }
            totalIntersections.push(...intersections);
        }
    });
    if (boolOnly) return totalIntersections.length ? true : false;
    return totalIntersections;
}
async function getOrigin(region) {
    let originUuid = region.flags['chris-premades']?.region?.origin;
    if (!originUuid) return;
    return await fromUuid(originUuid);
}
export let regionUtils = {
    createRegions,
    templateToRegionShape,
    templateDataToRegionShape,
    templateDataToRegionData,
    getCastData,
    getCastLevel,
    getBaseLevel,
    setCastData,
    setCastLevel,
    setBaseLevel,
    getSaveDC,
    setSaveDC,
    rayIntersectsRegion,
    getIntersections,
    getOrigin
};