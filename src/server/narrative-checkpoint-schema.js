const CHECKPOINT_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['playerAttempts', 'consequences', 'worldChanges', 'relationDelta', 'narrativeEvents', 'questionEvolution', 'sceneResolution', 'activateNextSceneId', 'revealableInfoAdds', 'memoryAdds', 'stagnation', 'consequenceSummary'],
  properties: {
    playerAttempts: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['exchangeId', 'description'], properties: { exchangeId: { type: 'string' }, description: { type: 'string' } } } },
    consequences: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['exchangeId', 'description', 'evidence'], properties: { exchangeId: { type: 'string' }, description: { type: 'string' }, evidence: { type: 'string' } } } },
    worldChanges:{type:'array',items:{type:'object',additionalProperties:false,required:['path','value','evidenceExchangeId','evidence'],properties:{path:{type:'string'},value:{anyOf:[{type:'string'},{type:'null'},{type:'array',items:{type:'string'}}]},evidenceExchangeId:{type:'string'},evidence:{type:'string'}}}},
    relationDelta: { anyOf: [{ type: 'null' }, { type: 'object', additionalProperties: false, required: ['trust','attraction','irritation','curiosity','vulnerability','reason'], properties: { trust:{type:'integer',minimum:-4,maximum:4}, attraction:{type:'integer',minimum:-4,maximum:4}, irritation:{type:'integer',minimum:-4,maximum:4}, curiosity:{type:'integer',minimum:-4,maximum:4}, vulnerability:{type:'integer',minimum:-4,maximum:4}, reason:{type:'string'} } }] },
    narrativeEvents: { type:'array', items:{type:'object',additionalProperties:false,required:['description','evidenceExchangeId','evidence'],properties:{description:{type:'string'},evidenceExchangeId:{type:'string'},evidence:{type:'string'}}}},
    questionEvolution: { type:['string','null'] },
    sceneResolution: { type:'object',additionalProperties:false,required:['resolved','reason','evidenceExchangeId','evidence'],properties:{resolved:{type:'boolean'},reason:{type:['string','null']},evidenceExchangeId:{type:['string','null']},evidence:{type:['string','null']}}},
    activateNextSceneId: { type:['string','null'] }, revealableInfoAdds:{type:'array',items:{type:'string'}},
    memoryAdds:{type:'array',items:{type:'object',additionalProperties:false,required:['content','sourceExchangeId','durabilityReason'],properties:{content:{type:'string'},sourceExchangeId:{type:'string'},durabilityReason:{type:'string'}}}},
    stagnation:{type:'boolean'}, consequenceSummary:{type:['string','null']},
  },
};
module.exports = { CHECKPOINT_SCHEMA };
